/**
 * HTTP handlers for the admin "Download Photos" feature.
 */

import { Request, Response } from 'express';

import { env } from '../config/env';
import * as photoExportService from '../services/photoExport.service';
import { ApiError } from '../utils/ApiError';
import { parseExportFilters, parsePaging, zipFileName } from '../utils/photoExport';

/** 'all', or a folder key from the summary (a class_label, e.g. 'southern_rust'). */
function parseDisease(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') return 'all';
  const text = value.trim();
  if (!/^[A-Za-z0-9_]{1,50}$/.test(text)) {
    throw ApiError.badRequest('Invalid disease');
  }
  return text;
}

/**
 * GET /api/photo-export/summary?from=&to=&barangay=&minConfidence=&reportedOnly=
 * Admin only. Photo count + size for each of the 4 disease folders, for the
 * page to show before anything is downloaded, plus what the Detections page
 * shows for the same filters, and anything that is NOT in a folder (hidden
 * by the optional `minConfidence`, or a label that is none of the 4 classes).
 * `minConfidence` is optional (blank = every detection is included); when
 * set it hides UNREVIEWED photos below it - reviewed photos always stay.
 */
export async function getSummary(req: Request, res: Response): Promise<void> {
  const filters = parseExportFilters(req.query);
  const data = await photoExportService.buildSummary(filters);
  res.status(200).json({ success: true, data });
}

/**
 * GET /api/photo-export/folder/:folder?<same filters as /summary>&page=1&limit=24
 * Admin only. One page of the photos in ONE folder, for the "view photos"
 * modal. `:folder` is the key the summary gives (a class_label, e.g.
 * southern_rust) or the folder name as it appears in the ZIP (e.g. Gray_Leaf_Spot).
 *
 * It applies the very same filters and folder rules as /summary and
 * /download (they all start from selectExportPhotos), so `total` here always
 * equals the count in the table and the number of photos in that ZIP folder.
 */
export async function getFolderPhotos(req: Request, res: Response): Promise<void> {
  const filters = parseExportFilters(req.query);
  const { page, limit } = parsePaging(req.query);
  const folder = parseDisease(req.params.folder);
  if (folder === 'all') {
    throw ApiError.badRequest('Pick one folder');
  }

  const data = await photoExportService.buildFolderPage(filters, folder, page, limit);
  res.status(200).json({ success: true, data });
}

/**
 * GET /api/photo-export/image/:scanId
 * Admin only. The photo behind one scan. The page loads these through
 * <img> tags, which cannot send an Authorization header, so the route
 * (like /download) also accepts the login token as ?token=.
 */
export async function getPhotoImage(req: Request, res: Response): Promise<void> {
  const scanId = Number(req.params.scanId);
  if (!Number.isInteger(scanId) || scanId < 1) {
    throw ApiError.badRequest('Invalid scan id');
  }

  const file = await photoExportService.getScanImagePath(scanId);
  if (!file) {
    throw ApiError.notFound('Photo not found', 'PHOTO_NOT_FOUND');
  }

  // Tied to the login, so never shared caches; the browser may keep it
  // for an hour so paging back and forth in the modal is instant.
  res.set('Cache-Control', 'private, max-age=3600');
  res.sendFile(file, { dotfiles: 'deny' });
}

/**
 * GET /api/photo-export/download?disease=all|<key>&<same filters as /summary>
 * Admin only. Streams a ZIP with one folder per disease (or just the one
 * disease asked for).
 *
 * Every refusal (bad filter, nothing to download, too many photos) is
 * answered here, BEFORE the first byte of the ZIP is written.
 */
export async function downloadZip(req: Request, res: Response): Promise<void> {
  const filters = parseExportFilters(req.query);
  const disease = parseDisease(req.query.disease);

  const { photos: everything } = await photoExportService.selectExportPhotos(filters);
  const photos =
    disease === 'all' ? everything : everything.filter((photo) => photo.bucketKey === disease);

  if (photos.length === 0) {
    throw ApiError.notFound('No photos match these filters.', 'EXPORT_EMPTY');
  }

  const maxPhotos = env.photoExport.maxPhotos;
  if (photos.length > maxPhotos) {
    throw new ApiError(
      413,
      `This selection has ${photos.length.toLocaleString('en-US')} photos, but one ZIP can hold ` +
        `${maxPhotos.toLocaleString('en-US')}. Narrow the date range or barangay, or download one disease at a time.`,
      'EXPORT_TOO_LARGE'
    );
  }

  const name = zipFileName(new Date(), disease === 'all' ? undefined : photos[0].folder);

  try {
    await photoExportService.streamExportZip(photos, res, name);
  } catch (error) {
    // Once the ZIP has started (or the connection was dropped because it
    // failed) a JSON error body can no longer be sent - the service has
    // already logged it and cut the connection.
    if (res.headersSent || res.destroyed) {
      console.error('[photo-export] stopped after the download began:', error);
      return;
    }
    throw error;
  }
}

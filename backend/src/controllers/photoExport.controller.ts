/**
 * HTTP handlers for the admin "Download Photos" feature.
 */

import { Request, Response } from 'express';

import { env } from '../config/env';
import * as photoExportService from '../services/photoExport.service';
import { ApiError } from '../utils/ApiError';
import { parseExportFilters, zipFileName } from '../utils/photoExport';

/** 'all', or a bucket key from the summary (a class_label, or 'unknown'). */
function parseDisease(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') return 'all';
  const text = value.trim();
  if (!/^[A-Za-z0-9_]{1,50}$/.test(text)) {
    throw ApiError.badRequest('Invalid disease');
  }
  return text;
}

/**
 * GET /api/photo-export/summary?from=&to=&barangay=&minConfidence=&threshold=&reportedOnly=
 * Admin only. Photo count + size per disease folder, for the page to show
 * before anything is downloaded.
 */
export async function getSummary(req: Request, res: Response): Promise<void> {
  const filters = parseExportFilters(req.query);
  const data = await photoExportService.buildSummary(filters);
  res.status(200).json({ success: true, data });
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

  const everything = await photoExportService.loadExportPhotos(filters);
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

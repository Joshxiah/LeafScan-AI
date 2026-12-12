/**
 * "Download Photos" for the CAO admin platform.
 *
 * Packs the leaf photos farmers took (the `detections` table) into a ZIP
 * with one folder per disease, plus a metadata.csv and, when a photo's file
 * is gone, a missing_files.txt.
 *
 * The ZIP is STREAMED: files are read from disk one at a time and piped
 * straight into the HTTP response, so memory use stays flat however many
 * photos there are, and nothing is written to a temp file.
 */

import fsp from 'fs/promises';
import path from 'path';
import archiver from 'archiver';
import type { Response } from 'express';
import type { RowDataPacket } from 'mysql2';

import { pool } from '../config/database';
import { env } from '../config/env';
import {
  assignFolders,
  bucketForScan,
  effectiveLabel,
  mapLimit,
  photoFileName,
  toCsv,
  UNKNOWN_KEY,
  UNKNOWN_LABEL,
  type ExportFilters,
  type ScanLabelInput,
} from '../utils/photoExport';

/** Absolute path to backend/uploads - the same folder the upload middleware writes to. */
const UPLOAD_DIRECTORY = path.resolve(__dirname, '../../', env.upload.dir);

/** How many files are stat()-ed at once. */
const STAT_CONCURRENCY = 32;

/** One photo that belongs in the export. */
export interface ExportPhoto {
  scanId: number;
  farmerId: number;
  barangay: string | null;
  detectedAt: Date;
  confidence: number;
  aiPredictedClass: string;
  reviewStatus: ScanLabelInput['reviewStatus'];
  modelVersion: string | null;
  /** The label the scan really has (CAO correction, else the model's) - even when it was filed under Unknown. */
  effectiveClass: string | null;
  effectiveDisplayName: string | null;
  /** The folder bucket: a class_label, or 'unknown'. */
  bucketKey: string;
  bucketLabel: string;
  folder: string;
  fileName: string;
  /** The stored "uploads/xxx.jpg" value. */
  imagePath: string;
  absolutePath: string;
}

interface ScanRow extends RowDataPacket {
  id: number;
  user_id: number;
  image_path: string;
  predicted_class: string;
  confidence_score: number;
  review_status: ScanLabelInput['reviewStatus'];
  corrected_class: string | null;
  model_version: string | null;
  detected_at: Date;
  barangay: string | null;
  predicted_display_name: string | null;
  corrected_display_name: string | null;
}

/** 'YYYY-MM-DD' of the day after `day` (UTC), so "to" can be an exclusive upper bound. */
function nextDay(day: string): string {
  return new Date(Date.parse(day) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * Every photo matching the filters, each with its folder and file name.
 * Folders are decided over the WHOLE filtered set, so a single-disease
 * download names its folder exactly as "Download All" does.
 */
export async function loadExportPhotos(filters: ExportFilters): Promise<ExportPhoto[]> {
  const conditions: string[] = [];
  const params: (string | number)[] = [];

  // Same UTC-day meaning as DATE(d.detected_at) on the Detections page
  // (the DB session is UTC, see config/database.ts), written so an index can be used.
  if (filters.from) {
    conditions.push('d.detected_at >= ?');
    params.push(filters.from);
  }
  if (filters.to) {
    conditions.push('d.detected_at < ?');
    params.push(nextDay(filters.to));
  }
  if (filters.barangay) {
    conditions.push('COALESCE(f.barangay, f.address) = ?');
    params.push(filters.barangay);
  }
  if (filters.minConfidence !== undefined) {
    conditions.push('d.confidence_score >= ?');
    params.push(filters.minConfidence);
  }
  if (filters.reportedOnly) {
    // Matched on the bare file name, like isUploadReferenced() does, so a
    // stored value with or without the "uploads/" prefix still matches.
    conditions.push(
      `SUBSTRING_INDEX(d.image_path, '/', -1) IN
         (SELECT SUBSTRING_INDEX(ri.image_path, '/', -1) FROM report_images ri)`
    );
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const [rows] = await pool.query<ScanRow[]>(
    `SELECT
       d.id, d.user_id, d.image_path, d.predicted_class, d.confidence_score,
       d.review_status, d.corrected_class, d.model_version, d.detected_at,
       COALESCE(f.barangay, f.address) AS barangay,
       dis.display_name  AS predicted_display_name,
       cdis.display_name AS corrected_display_name
     FROM detections d
     LEFT JOIN farmers  f    ON f.user_id = d.user_id
     LEFT JOIN diseases dis  ON dis.class_label = d.predicted_class
     LEFT JOIN diseases cdis ON cdis.class_label = d.corrected_class
     ${where}
     ORDER BY d.detected_at DESC, d.id DESC`,
    params
  );

  // One photo file = one entry. A retried scan upload can leave two rows
  // pointing at the same file; exporting both would put a duplicate image
  // in the training set. The newest row wins (rows are newest-first).
  const seenFiles = new Set<string>();
  const unique = rows.filter((row) => {
    const fileName = path.basename(row.image_path);
    if (seenFiles.has(fileName)) return false;
    seenFiles.add(fileName);
    return true;
  });

  const labelled = unique.map((row) => {
    const input: ScanLabelInput = {
      predictedClass: row.predicted_class,
      predictedDisplayName: row.predicted_display_name,
      reviewStatus: row.review_status,
      correctedClass: row.corrected_class,
      correctedDisplayName: row.corrected_display_name,
      confidence: row.confidence_score,
    };
    return { row, input, bucket: bucketForScan(input, filters.lowConfidenceThreshold) };
  });

  // Sorted by key first, so a name clash is always resolved the same way.
  const folders = assignFolders(
    labelled.map((item) => item.bucket).sort((a, b) => a.key.localeCompare(b.key))
  );

  return labelled.map(({ row, input, bucket }) => {
    const effective = effectiveLabel(input);
    return {
      scanId: row.id,
      farmerId: row.user_id,
      barangay: row.barangay,
      detectedAt: row.detected_at,
      confidence: row.confidence_score,
      aiPredictedClass: row.predicted_class,
      reviewStatus: row.review_status,
      modelVersion: row.model_version,
      effectiveClass: effective?.key ?? null,
      effectiveDisplayName: effective?.label ?? null,
      bucketKey: bucket.key,
      bucketLabel: bucket.label,
      folder: folders.get(bucket.key) as string,
      fileName: photoFileName(row.detected_at, row.id, row.confidence_score, row.image_path),
      imagePath: row.image_path,
      // basename() makes it impossible for a stored value to point outside uploads/.
      absolutePath: path.resolve(UPLOAD_DIRECTORY, path.basename(row.image_path)),
    };
  });
}

// ------------------------------------------------------------
// Checking the files on disk
// ------------------------------------------------------------

/** Why a photo's file cannot go in the ZIP, or null if it is fine. */
async function problemWithFile(photo: ExportPhoto): Promise<{ size: number; problem: string | null }> {
  try {
    const stats = await fsp.stat(photo.absolutePath);
    if (!stats.isFile()) return { size: 0, problem: 'not a regular file' };
    if (stats.size === 0) return { size: 0, problem: 'empty (0 bytes)' };
    return { size: stats.size, problem: null };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return { size: 0, problem: code === 'ENOENT' ? 'file not found on server' : `unreadable (${code ?? 'error'})` };
  }
}

// ------------------------------------------------------------
// Summary (counts + sizes for the admin page)
// ------------------------------------------------------------

export interface PhotoGroup {
  /** class_label, or 'unknown'. Pass it back as ?disease= to download just this folder. */
  key: string;
  label: string;
  folder: string;
  /** Photos on record for this folder. */
  count: number;
  /** Total size of those photos' files that exist on disk. */
  bytes: number;
  /** Photos whose file is missing / empty on the server (they are skipped in the ZIP). */
  missing: number;
}

export interface PhotoSummary {
  total: number;
  totalBytes: number;
  missing: number;
  /** The per-ZIP photo cap (PHOTO_EXPORT_MAX_PHOTOS). */
  maxPhotos: number;
  lowConfidenceThreshold: number;
  groups: PhotoGroup[];
}

export async function buildSummary(filters: ExportFilters): Promise<PhotoSummary> {
  const photos = await loadExportPhotos(filters);
  const checks = await mapLimit(photos, STAT_CONCURRENCY, problemWithFile);

  const groups = new Map<string, PhotoGroup>();
  photos.forEach((photo, index) => {
    let group = groups.get(photo.bucketKey);
    if (!group) {
      group = {
        key: photo.bucketKey,
        label: photo.bucketKey === UNKNOWN_KEY ? UNKNOWN_LABEL : photo.bucketLabel,
        folder: photo.folder,
        count: 0,
        bytes: 0,
        missing: 0,
      };
      groups.set(photo.bucketKey, group);
    }
    group.count += 1;
    group.bytes += checks[index].size;
    if (checks[index].problem) group.missing += 1;
  });

  // Alphabetical, with the Unknown folder always last.
  const sorted = [...groups.values()].sort((a, b) => {
    if (a.key === UNKNOWN_KEY) return 1;
    if (b.key === UNKNOWN_KEY) return -1;
    return a.label.localeCompare(b.label);
  });

  return {
    total: photos.length,
    totalBytes: sorted.reduce((sum, group) => sum + group.bytes, 0),
    missing: sorted.reduce((sum, group) => sum + group.missing, 0),
    maxPhotos: env.photoExport.maxPhotos,
    lowConfidenceThreshold: filters.lowConfidenceThreshold,
    groups: sorted,
  };
}

// ------------------------------------------------------------
// The ZIP
// ------------------------------------------------------------

const CSV_HEADERS = [
  'scan_id',
  'folder',
  'file_name',
  'disease',
  'class_label',
  'ai_predicted_class',
  'confidence_percent',
  'review_status',
  'date_captured_utc',
  'barangay',
  'farmer_id',
  'model_version',
];

function metadataCsv(photos: ExportPhoto[]): string {
  return toCsv(
    CSV_HEADERS,
    photos.map((photo) => [
      photo.scanId,
      photo.folder,
      photo.fileName,
      photo.effectiveDisplayName,
      photo.effectiveClass,
      photo.aiPredictedClass,
      photo.confidence,
      photo.reviewStatus,
      `${photo.detectedAt.toISOString().slice(0, 19)}Z`,
      photo.barangay,
      photo.farmerId,
      photo.modelVersion,
    ])
  );
}

function missingFilesText(missing: { photo: ExportPhoto; problem: string }[]): string {
  return [
    'LeafScan AI - photos that could not be added to this ZIP',
    `Created: ${new Date().toISOString()}`,
    '',
    `${missing.length} photo(s) are on record but their image file is missing, empty or`,
    'unreadable on the server. They are not in this ZIP and not in metadata.csv.',
    '',
    ...missing.map(
      ({ photo, problem }) => `scan ${photo.scanId} | ${photo.imagePath} | ${problem}`
    ),
    '',
  ].join('\r\n');
}

/**
 * Streams `photos` to `res` as a ZIP:
 *
 *   <Folder>/<date>_<scanId>_<confidence>.<ext>
 *   metadata.csv
 *   missing_files.txt   (only when some file could not be added)
 *
 * A photo whose file is missing or empty is skipped and listed, never fatal.
 * If something breaks AFTER the download has begun, the connection is
 * dropped so the browser reports a failed download instead of keeping a
 * truncated ZIP that looks complete.
 */
export async function streamExportZip(
  photos: ExportPhoto[],
  res: Response,
  downloadName: string
): Promise<void> {
  // Check every file before sending anything, so metadata.csv matches
  // exactly what is in the ZIP.
  const checks = await mapLimit(photos, STAT_CONCURRENCY, problemWithFile);
  const present: ExportPhoto[] = [];
  const missing: { photo: ExportPhoto; problem: string }[] = [];
  photos.forEach((photo, index) => {
    const { problem } = checks[index];
    if (problem) missing.push({ photo, problem });
    else present.push(photo);
  });

  // JPEG/PNG/WEBP are already compressed: "store" skips deflate, which
  // would burn CPU on the VPS for ~0% saving.
  const archive = archiver('zip', { store: true });

  res.status(200);
  res.set({
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="${downloadName}"`,
    'Cache-Control': 'no-store',
    // Tell Nginx not to spool this response to disk before sending it.
    'X-Accel-Buffering': 'no',
  });

  // The browser cancelled or the connection died: stop reading files.
  res.on('close', () => {
    if (!res.writableFinished) archive.abort();
  });

  archive.on('warning', (error) => {
    console.warn('[photo-export] warning:', error.message);
  });
  archive.on('error', (error) => {
    console.error('[photo-export] ZIP failed:', error);
    res.destroy(error);
  });

  archive.pipe(res);

  // archive.file() opens each file lazily when its turn comes, so even
  // thousands of photos never hold thousands of file handles open.
  for (const photo of present) {
    archive.file(photo.absolutePath, { name: `${photo.folder}/${photo.fileName}` });
  }
  archive.append(Buffer.from(metadataCsv(present), 'utf8'), { name: 'metadata.csv' });
  if (missing.length > 0) {
    archive.append(Buffer.from(missingFilesText(missing), 'utf8'), { name: 'missing_files.txt' });
  }

  await archive.finalize();
}

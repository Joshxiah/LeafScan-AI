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
  EXPORT_CLASSES,
  findExportClass,
  hasPhotoExtension,
  mapLimit,
  paginate,
  partitionScans,
  photoFileName,
  resolveExportClass,
  toCsv,
  type ExportFilters,
  type ReviewStatus,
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
  reviewStatus: ReviewStatus;
  /** A CAO reviewer confirmed or corrected this photo. */
  reviewed: boolean;
  /** Only for a corrected photo: the class the model first predicted (a class_label). */
  originalPrediction: string | null;
  modelVersion: string | null;
  /** The photo's FINAL label = its folder: a class_label, one of the 4. */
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
  review_status: ReviewStatus;
  corrected_class: string | null;
  model_version: string | null;
  detected_at: Date;
  barangay: string | null;
}

/** 'YYYY-MM-DD' of the day after `day` (UTC), so "to" can be an exclusive upper bound. */
function nextDay(day: string): string {
  return new Date(Date.parse(day) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** What the export contains under a set of filters. */
export interface ExportSelection {
  /** The photos that go in the export, each filed in its folder. */
  photos: ExportPhoto[];
  /** Photos that match the date / barangay / report filters but are NOT exported (rule 3 of decideExport). */
  leftOut: number;
}

/**
 * THE one place that decides what the export contains. The summary, the
 * folder viewer, every ZIP and metadata.csv all start here, so their
 * numbers always agree:
 *
 *   photos.length + leftOut = every photo matching from / to / barangay /
 *   reportedOnly (one file counted once).
 *
 * Which photos are included is decided by decideExport() (utils/photoExport.ts).
 */
export async function selectExportPhotos(filters: ExportFilters): Promise<ExportSelection> {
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
  // No confidence condition here: "Min confidence" only applies to UNREVIEWED
  // photos, so decideExport() applies it - a reviewed photo must stay in.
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
       COALESCE(f.barangay, f.address) AS barangay
     FROM detections d
     LEFT JOIN farmers f ON f.user_id = d.user_id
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

  const { included, leftOut } = partitionScans(
    unique.map((row) => ({
      row,
      predictedClass: row.predicted_class,
      reviewStatus: row.review_status,
      correctedClass: row.corrected_class,
      confidence: Number(row.confidence_score),
    })),
    filters.minConfidence
  );

  const photos = included.map(({ scan: { row }, decision }): ExportPhoto => {
    const { exportClass } = decision;
    return {
      scanId: row.id,
      farmerId: row.user_id,
      barangay: row.barangay,
      detectedAt: row.detected_at,
      confidence: row.confidence_score,
      aiPredictedClass: row.predicted_class,
      reviewStatus: row.review_status,
      reviewed: decision.reviewed,
      originalPrediction: decision.originalPrediction,
      modelVersion: row.model_version,
      bucketKey: exportClass.key,
      bucketLabel: exportClass.label,
      folder: exportClass.folder,
      fileName: photoFileName(row.detected_at, row.id, row.confidence_score, row.image_path),
      imagePath: row.image_path,
      // basename() makes it impossible for a stored value to point outside uploads/.
      absolutePath: path.resolve(UPLOAD_DIRECTORY, path.basename(row.image_path)),
    };
  });

  return { photos, leftOut };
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
  /** class_label. Pass it back as ?disease= to download just this folder. */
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
  /** Photos in the 4 folders (= what "Download All" contains). */
  total: number;
  totalBytes: number;
  missing: number;
  /** Photos matching the filters that are NOT exported (unreviewed below minConfidence, or no usable label). */
  leftOut: number;
  /** The per-ZIP photo cap (PHOTO_EXPORT_MAX_PHOTOS). */
  maxPhotos: number;
  /** The "Min confidence" that was applied to unreviewed photos. */
  minConfidence: number;
  /** Always exactly the 4 folders, in the same order, even when one is empty. */
  groups: PhotoGroup[];
}

export async function buildSummary(filters: ExportFilters): Promise<PhotoSummary> {
  const { photos, leftOut } = await selectExportPhotos(filters);
  const checks = await mapLimit(photos, STAT_CONCURRENCY, problemWithFile);

  const groups = new Map<string, PhotoGroup>(
    EXPORT_CLASSES.map((exportClass) => [
      exportClass.key,
      {
        key: exportClass.key,
        label: exportClass.label,
        folder: exportClass.folder,
        count: 0,
        bytes: 0,
        missing: 0,
      },
    ])
  );

  photos.forEach((photo, index) => {
    const group = groups.get(photo.bucketKey) as PhotoGroup;
    group.count += 1;
    group.bytes += checks[index].size;
    if (checks[index].problem) group.missing += 1;
  });

  const list = [...groups.values()];

  return {
    total: photos.length,
    totalBytes: list.reduce((sum, group) => sum + group.bytes, 0),
    missing: list.reduce((sum, group) => sum + group.missing, 0),
    leftOut,
    maxPhotos: env.photoExport.maxPhotos,
    minConfidence: filters.minConfidence,
    groups: list,
  };
}

// ------------------------------------------------------------
// One folder, a page at a time (the "view photos" modal)
// ------------------------------------------------------------

/** Where the admin web loads a scan's photo from (see getScanImagePath). */
export const PHOTO_IMAGE_URL_PREFIX = '/api/photo-export/image';

/** One photo as the "view photos" modal shows it. */
export interface FolderPhoto {
  /** The scan (detections row) id. */
  id: number;
  /** Authenticated, admin-only URL of the image. Not a public file. */
  imageUrl: string;
  /** The name this photo gets inside the ZIP. */
  fileName: string;
  /** The photo's final label (= its folder): the CAO's correction if there is one, else the model's. */
  label: string;
  classLabel: string;
  /** What the model predicted, even when a reviewer changed it. null if that class has no folder. */
  predictedLabel: string | null;
  predictedClass: string;
  /** 0-100. */
  confidence: number;
  /** ISO 8601, UTC. */
  detectedAt: string;
  barangay: string | null;
  farmerId: number;
  reviewStatus: ReviewStatus;
  /** Set only when a reviewer corrected the label: what the model originally said. */
  correctedFrom: string | null;
  /** false when the image file is gone from the server. */
  fileAvailable: boolean;
}

export interface FolderPage {
  /** The folder's class_label - the same key the summary and the ZIP download use. null if `folder` in the URL is not one of the 4. */
  key: string | null;
  label: string | null;
  folder: string | null;
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
  minConfidence: number;
  photos: FolderPhoto[];
}

/**
 * One page of the photos in ONE folder.
 *
 * It starts from selectExportPhotos() - the very function the summary
 * counts and the ZIP are built from - and only keeps the photos filed in
 * this folder. So the folder's `total` is, by construction, the count the
 * table shows and the number of photos the ZIP contains.
 *
 * A folder with no photos under these filters is not an error: it comes
 * back empty (total 0), which the page shows as "No photos match".
 */
export async function buildFolderPage(
  filters: ExportFilters,
  folderOrKey: string,
  page: number,
  limit: number
): Promise<FolderPage> {
  const exportClass = resolveExportClass(folderOrKey);
  const { photos: everything } = await selectExportPhotos(filters);
  const inFolder = exportClass
    ? everything.filter((photo) => photo.bucketKey === exportClass.key)
    : [];

  const slice = paginate(inFolder, page, limit);

  // Only this page's files are checked on disk (not the whole folder).
  const checks = await mapLimit(slice.items, STAT_CONCURRENCY, problemWithFile);

  const photos: FolderPhoto[] = slice.items.map((photo, index) => ({
    id: photo.scanId,
    imageUrl: `${PHOTO_IMAGE_URL_PREFIX}/${photo.scanId}`,
    fileName: photo.fileName,
    label: photo.bucketLabel,
    classLabel: photo.bucketKey,
    predictedLabel: findExportClass(photo.aiPredictedClass)?.label ?? null,
    predictedClass: photo.aiPredictedClass,
    confidence: photo.confidence,
    detectedAt: photo.detectedAt.toISOString(),
    barangay: photo.barangay,
    farmerId: photo.farmerId,
    reviewStatus: photo.reviewStatus,
    correctedFrom: photo.originalPrediction
      ? (findExportClass(photo.originalPrediction)?.label ?? photo.originalPrediction)
      : null,
    fileAvailable: checks[index].problem === null,
  }));

  return {
    key: exportClass?.key ?? null,
    label: exportClass?.label ?? null,
    folder: exportClass?.folder ?? null,
    total: slice.total,
    page: slice.page,
    limit: slice.limit,
    totalPages: slice.totalPages,
    hasMore: slice.hasMore,
    minConfidence: filters.minConfidence,
    photos,
  };
}

/**
 * The file on disk behind one scan, for the admin-only image route. null
 * when the scan does not exist, its file is not a photo type, or the
 * file is gone. Only the file NAME of the stored path is used, so a
 * stored value can never point outside the uploads folder.
 */
export async function getScanImagePath(scanId: number): Promise<string | null> {
  const [rows] = await pool.query<(RowDataPacket & { image_path: string })[]>(
    'SELECT image_path FROM detections WHERE id = ? LIMIT 1',
    [scanId]
  );
  const stored = rows[0]?.image_path;
  if (!stored || !hasPhotoExtension(stored)) return null;

  const absolutePath = path.resolve(UPLOAD_DIRECTORY, path.basename(stored));
  try {
    const stats = await fsp.stat(absolutePath);
    return stats.isFile() && stats.size > 0 ? absolutePath : null;
  } catch {
    return null;
  }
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
  // Appended last so anything that reads this file by column position keeps working.
  'reviewed',
  'original_prediction',
];

function metadataCsv(photos: ExportPhoto[]): string {
  return toCsv(
    CSV_HEADERS,
    photos.map((photo) => [
      photo.scanId,
      photo.folder,
      photo.fileName,
      photo.bucketLabel,
      photo.bucketKey,
      photo.aiPredictedClass,
      photo.confidence,
      photo.reviewStatus,
      `${photo.detectedAt.toISOString().slice(0, 19)}Z`,
      photo.barangay,
      photo.farmerId,
      photo.modelVersion,
      photo.reviewed ? 'yes' : 'no',
      photo.originalPrediction,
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

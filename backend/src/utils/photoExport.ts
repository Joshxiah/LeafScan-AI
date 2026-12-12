/**
 * Pure helpers for the "Download Photos" export (no database, no disk).
 *
 * Everything that decides WHERE a photo goes, WHAT it is called and how
 * the metadata sheet is written lives here, so it can be unit-tested
 * without MySQL. The database query and the streaming are in
 * services/photoExport.service.ts.
 */

import path from 'path';

import { ApiError } from './ApiError';

/**
 * Default for "Min confidence": an UNREVIEWED photo is exported only when
 * the model was at least this sure (0-100). CAO-reviewed photos ignore it.
 */
export const DEFAULT_MIN_CONFIDENCE = 70;

const ALLOWED_PHOTO_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

// ------------------------------------------------------------
// Query-string filters
// ------------------------------------------------------------

export interface ExportFilters {
  /** Inclusive scan-date range, 'YYYY-MM-DD' (UTC day, same as the Detections page). */
  from?: string;
  to?: string;
  barangay?: string;
  /** Unreviewed photos below this confidence (0-100) are left out. Reviewed photos ignore it. */
  minConfidence: number;
  /** Only photos a farmer attached to a CAO report. */
  reportedOnly: boolean;
}

function single(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function parseDate(name: string, value: unknown): string | undefined {
  const text = single(value);
  if (text === undefined) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(text))) {
    throw ApiError.badRequest(`${name} must look like YYYY-MM-DD`);
  }
  return text;
}

function parsePercent(name: string, value: unknown): number | undefined {
  const text = single(value);
  if (text === undefined) return undefined;
  const number = Number(text);
  if (!Number.isFinite(number) || number < 0 || number > 100) {
    throw ApiError.badRequest(`${name} must be a number from 0 to 100`);
  }
  return number;
}

/** Validates the filter query params shared by /summary and /download. Throws a 400 ApiError. */
export function parseExportFilters(query: Record<string, unknown>): ExportFilters {
  const from = parseDate('from', query.from);
  const to = parseDate('to', query.to);
  if (from && to && from > to) {
    throw ApiError.badRequest('"from" must not be after "to"');
  }

  const barangay = single(query.barangay);
  if (barangay && barangay.length > 150) {
    throw ApiError.badRequest('barangay is too long');
  }

  const reported = single(query.reportedOnly);

  return {
    from,
    to,
    barangay,
    minConfidence: parsePercent('minConfidence', query.minConfidence) ?? DEFAULT_MIN_CONFIDENCE,
    reportedOnly: reported === '1' || reported === 'true',
  };
}

// ------------------------------------------------------------
// Paging through ONE folder (the "view photos" modal)
// ------------------------------------------------------------

export const DEFAULT_FOLDER_PAGE_SIZE = 24;
export const MAX_FOLDER_PAGE_SIZE = 60;

/** Validates ?page= (default 1) and ?limit= (default 24, at most 60). Throws a 400 ApiError. */
export function parsePaging(query: Record<string, unknown>): { page: number; limit: number } {
  const pageText = single(query.page);
  const limitText = single(query.limit);

  const page = pageText === undefined ? 1 : Number(pageText);
  if (!Number.isInteger(page) || page < 1) {
    throw ApiError.badRequest('page must be a whole number, 1 or more');
  }

  const limit = limitText === undefined ? DEFAULT_FOLDER_PAGE_SIZE : Number(limitText);
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_FOLDER_PAGE_SIZE) {
    throw ApiError.badRequest(`limit must be a whole number from 1 to ${MAX_FOLDER_PAGE_SIZE}`);
  }

  return { page, limit };
}

/** One page (1-based) of `items`, plus the totals the client needs to keep paging. */
export function paginate<T>(
  items: readonly T[],
  page: number,
  limit: number
): { items: T[]; total: number; page: number; limit: number; totalPages: number; hasMore: boolean } {
  const total = items.length;
  const start = (page - 1) * limit;
  return {
    items: items.slice(start, start + limit),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
    hasMore: start + limit < total,
  };
}

// ------------------------------------------------------------
// The 4 folders, and which photos go in them
// ------------------------------------------------------------

/**
 * The ONLY folders the export has. They are fixed on purpose and NOT read
 * from the diseases table: the export must always be exactly these four,
 * even if the disease library grows or a display name is edited. (The
 * model's fifth label, "not_corn", is not a disease and has no folder.)
 * Alphabetical by label, which is the order the admin page lists them in.
 */
export const EXPORT_CLASSES = [
  { key: 'gray_leaf_spot', label: 'Gray Leaf Spot', folder: 'Gray_Leaf_Spot' },
  { key: 'healthy', label: 'Healthy Corn Leaf', folder: 'Healthy_Corn_Leaf' },
  { key: 'northern_leaf_blight', label: 'Northern Leaf Blight', folder: 'Northern_Leaf_Blight' },
  { key: 'southern_rust', label: 'Southern Rust', folder: 'Southern_Rust' },
] as const;

export type ExportClass = (typeof EXPORT_CLASSES)[number];

/** The export class for a class_label, or undefined for anything else (null, '', 'not_corn', ...). */
export function findExportClass(classLabel: string | null | undefined): ExportClass | undefined {
  return EXPORT_CLASSES.find((exportClass) => exportClass.key === classLabel);
}

/**
 * Which folder does "gray_leaf_spot" (the key the admin page sends) or
 * "Gray_Leaf_Spot" (the folder name inside the ZIP) mean? Exact match only,
 * no case folding or partial matching. undefined when it is neither.
 */
export function resolveExportClass(folderOrKey: string): ExportClass | undefined {
  return (
    EXPORT_CLASSES.find((exportClass) => exportClass.folder === folderOrKey) ??
    EXPORT_CLASSES.find((exportClass) => exportClass.key === folderOrKey)
  );
}

export type ReviewStatus = 'unreviewed' | 'confirmed' | 'corrected';

/** The columns of one scan that decide whether (and where) its photo is exported. */
export interface ScanForExport {
  predictedClass: string | null;
  reviewStatus: ReviewStatus;
  correctedClass: string | null;
  confidence: number;
}

export interface ExportDecision {
  /** The folder the photo goes in: the scan's FINAL label. */
  exportClass: ExportClass;
  /** A CAO reviewer confirmed or corrected it. */
  reviewed: boolean;
  /** Only for a CAO-corrected photo: the class the model first predicted. Otherwise null. */
  originalPrediction: string | null;
}

/**
 * THE rule for what goes in the export. Every number the admin page shows,
 * every ZIP and metadata.csv is built from this one function, so they
 * cannot disagree.
 *
 *  1. A CAO-reviewed photo (confirmed or corrected) is ALWAYS included,
 *     whatever its confidence, in the folder of its final label: the
 *     corrected class if it was changed, otherwise the model's class.
 *  2. An unreviewed photo is included only when the model's class is one
 *     of the 4 AND its confidence is at or above `minConfidence`.
 *  3. Everything else returns null = left out: not in any folder, not in
 *     any ZIP, not counted in the folder totals.
 *
 * "Corrected" with no (or an unknown) corrected class has no usable final
 * label, so it is left out rather than falling back to the model's class:
 * the reviewer said that class was wrong.
 */
export function decideExport(scan: ScanForExport, minConfidence: number): ExportDecision | null {
  const corrected = scan.reviewStatus === 'corrected';
  const reviewed = corrected || scan.reviewStatus === 'confirmed';

  const exportClass = findExportClass(corrected ? scan.correctedClass : scan.predictedClass);
  if (!exportClass) return null;

  // Written as !(x >= y) so a missing / NaN confidence is left out, never let in.
  if (!reviewed && !(scan.confidence >= minConfidence)) return null;

  return { exportClass, reviewed, originalPrediction: corrected ? scan.predictedClass : null };
}

/**
 * Splits scans into the ones that go in the export (each with its
 * decision) and a count of the ones left out. included + leftOut always
 * equals scans.length.
 */
export function partitionScans<T extends ScanForExport>(
  scans: readonly T[],
  minConfidence: number
): { included: { scan: T; decision: ExportDecision }[]; leftOut: number } {
  const included: { scan: T; decision: ExportDecision }[] = [];
  let leftOut = 0;
  for (const scan of scans) {
    const decision = decideExport(scan, minConfidence);
    if (decision) included.push({ scan, decision });
    else leftOut += 1;
  }
  return { included, leftOut };
}

// ------------------------------------------------------------
// Names
// ------------------------------------------------------------

/** True when a stored image path ends in a photo extension (jpg, jpeg, png, webp). */
export function hasPhotoExtension(storedImagePath: string): boolean {
  return ALLOWED_PHOTO_EXTENSIONS.includes(path.extname(storedImagePath).toLowerCase());
}

/** The UTC calendar day of a scan, 'YYYY-MM-DD'. */
export function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * "<date>_<scanId>_<confidence>.<ext>", e.g. "2026-12-10_431_87.jpg".
 * The extension is the stored file's own (jpg, png or webp), never
 * forced to .jpg. Confidence is rounded to a whole percent.
 */
export function photoFileName(
  detectedAt: Date,
  scanId: number,
  confidence: number,
  storedImagePath: string
): string {
  const extension = path.extname(storedImagePath).toLowerCase();
  const safeExtension = ALLOWED_PHOTO_EXTENSIONS.includes(extension) ? extension : '.jpg';
  return `${utcDay(detectedAt)}_${scanId}_${Math.round(confidence)}${safeExtension}`;
}

/** Name of the downloaded .zip: "leafscan-photos_2026-12-12.zip" or "..._Southern_Rust_2026-12-12.zip". */
export function zipFileName(today: Date, folder?: string): string {
  const scope = folder ? `_${folder}` : '';
  return `leafscan-photos${scope}_${utcDay(today)}.zip`;
}

// ------------------------------------------------------------
// metadata.csv
// ------------------------------------------------------------

/**
 * One CSV cell. Quotes anything with a comma, quote or line break.
 * Text that starts with = + - @ (or a tab / CR) is prefixed with an
 * apostrophe: Excel would otherwise run it as a formula, and the
 * barangay is free text a farmer once typed.
 */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** A whole CSV: header + rows, CRLF line ends, and a UTF-8 BOM so Excel reads accents correctly. */
export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const lines = [headers, ...rows].map((row) => row.map(csvCell).join(','));
  return `﻿${lines.join('\r\n')}\r\n`;
}

// ------------------------------------------------------------
// Small async helper
// ------------------------------------------------------------

/** Like Promise.all(items.map(fn)) but with at most `limit` running at once. Keeps order. */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;

  async function worker(): Promise<void> {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

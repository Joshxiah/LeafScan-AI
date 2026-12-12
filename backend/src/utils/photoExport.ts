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

/** Folder for scans with no usable label, or an unreviewed low-confidence one. */
export const UNKNOWN_FOLDER = 'Unknown_or_Low_Confidence';

/** Bucket key of the unknown folder (a class_label can never be "unknown": labels are snake_case from the model). */
export const UNKNOWN_KEY = 'unknown';

/** Default for "below this %, an unreviewed scan is not trusted as a label". */
export const DEFAULT_LOW_CONFIDENCE_THRESHOLD = 70;

const ALLOWED_PHOTO_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

// ------------------------------------------------------------
// Query-string filters
// ------------------------------------------------------------

export interface ExportFilters {
  /** Inclusive scan-date range, 'YYYY-MM-DD' (UTC day, same as the Detections page). */
  from?: string;
  to?: string;
  barangay?: string;
  /** Drop photos below this confidence (0-100) entirely. */
  minConfidence?: number;
  /** Unreviewed photos below this confidence (0-100) go to the Unknown folder. */
  lowConfidenceThreshold: number;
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
    minConfidence: parsePercent('minConfidence', query.minConfidence),
    lowConfidenceThreshold:
      parsePercent('threshold', query.threshold) ?? DEFAULT_LOW_CONFIDENCE_THRESHOLD,
    reportedOnly: reported === '1' || reported === 'true',
  };
}

// ------------------------------------------------------------
// Which folder does a scan belong in?
// ------------------------------------------------------------

/** The columns of one scan that decide its folder. */
export interface ScanLabelInput {
  predictedClass: string | null;
  /** diseases.display_name for predictedClass, or null if that class is not in the library. */
  predictedDisplayName: string | null;
  reviewStatus: 'unreviewed' | 'confirmed' | 'corrected';
  correctedClass: string | null;
  correctedDisplayName: string | null;
  confidence: number;
}

export interface ScanBucket {
  /** The class_label the photo is filed under, or UNKNOWN_KEY. */
  key: string;
  /** Human-readable name of the bucket (display_name, or a fixed text for unknown). */
  label: string;
}

export const UNKNOWN_LABEL = 'Unknown / low confidence';

/**
 * The label a scan "really" has: the CAO's correction when there is one,
 * otherwise the model's prediction. null when that class is missing or is
 * not in the disease library (so it has no display name).
 */
export function effectiveLabel(scan: ScanLabelInput): ScanBucket | null {
  const useCorrection = scan.reviewStatus === 'corrected' && !!scan.correctedClass;
  const key = useCorrection ? scan.correctedClass : scan.predictedClass;
  const label = useCorrection ? scan.correctedDisplayName : scan.predictedDisplayName;
  return key && label ? { key, label } : null;
}

/**
 * Decides the bucket (= folder) for one scan.
 *
 *  - A CAO "corrected" scan uses the CORRECTED class: a human has
 *    verified it, which makes it a better label than the model's guess.
 *  - A CAO-reviewed scan (confirmed or corrected) is trusted whatever its
 *    confidence, so it skips the low-confidence rule.
 *  - Otherwise a scan below `lowConfidenceThreshold` is not trusted.
 *  - No label, or a label the disease library does not know, is Unknown.
 */
export function bucketForScan(scan: ScanLabelInput, lowConfidenceThreshold: number): ScanBucket {
  const unknown: ScanBucket = { key: UNKNOWN_KEY, label: UNKNOWN_LABEL };

  const label = effectiveLabel(scan);
  if (!label) return unknown;

  const humanReviewed = scan.reviewStatus === 'confirmed' || scan.reviewStatus === 'corrected';
  if (!humanReviewed && scan.confidence < lowConfidenceThreshold) return unknown;

  return label;
}

// ------------------------------------------------------------
// Names
// ------------------------------------------------------------

/**
 * "Southern Rust" -> "Southern_Rust". Letters and digits only, words
 * joined with single underscores, so the name is safe on Windows,
 * macOS and Linux and inside a ZIP (no spaces, slashes, dots or accents).
 */
export function sanitizeFolderName(name: string): string {
  const cleaned = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // strip accents: "Niño" -> "Nino"
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60)
    .replace(/_+$/g, '');
  return cleaned || 'Unnamed';
}

/**
 * Gives every bucket its own folder name. Two diseases can share a
 * display_name (it is not unique in the database), and a display_name
 * could even sanitize to the Unknown folder's name - either would
 * silently pour two classes into one folder, so the later one gets its
 * class_label appended.
 */
export function assignFolders(buckets: ScanBucket[]): Map<string, string> {
  const folders = new Map<string, string>();
  const used = new Set<string>([UNKNOWN_FOLDER.toLowerCase()]);

  for (const bucket of buckets) {
    if (folders.has(bucket.key)) continue;

    if (bucket.key === UNKNOWN_KEY) {
      folders.set(bucket.key, UNKNOWN_FOLDER);
      continue;
    }

    let folder = sanitizeFolderName(bucket.label);
    if (used.has(folder.toLowerCase())) {
      folder = `${folder}_${sanitizeFolderName(bucket.key)}`;
    }
    let candidate = folder;
    for (let n = 2; used.has(candidate.toLowerCase()); n++) {
      candidate = `${folder}_${n}`;
    }
    used.add(candidate.toLowerCase());
    folders.set(bucket.key, candidate);
  }

  return folders;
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

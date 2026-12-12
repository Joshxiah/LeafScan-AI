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

const ALLOWED_PHOTO_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];

// ------------------------------------------------------------
// Query-string filters
// ------------------------------------------------------------

export interface ExportFilters {
  /** Inclusive scan-date range, 'YYYY-MM-DD' (UTC day, same as the Detections page). */
  from?: string;
  to?: string;
  barangay?: string;
  /**
   * OPTIONAL. When set (0-100), unreviewed photos below it are hidden from the
   * export. Reviewed photos always stay. Not set (the default) = nothing is
   * hidden, so the export holds every detection.
   */
  minConfidence?: number;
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

/** Letters and digits only, lower-case: "Gray Leaf-Spot " -> "grayleafspot". */
function compactLabel(text: string): string {
  return text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

/**
 * Every spelling that means one of the 4 classes: its class_label, its
 * display name and its folder name - in any case and with any separators
 * ("gray_leaf_spot", "Gray Leaf Spot", "GRAY-LEAF-SPOT", "grayleafspot") -
 * plus a few known aliases.
 */
const CLASS_BY_SPELLING: ReadonlyMap<string, ExportClass> = (() => {
  const map = new Map<string, ExportClass>();
  for (const exportClass of EXPORT_CLASSES) {
    for (const spelling of [exportClass.key, exportClass.label, exportClass.folder]) {
      map.set(compactLabel(spelling), exportClass);
    }
  }
  const alias = (spelling: string, key: ExportClass['key']) =>
    map.set(compactLabel(spelling), EXPORT_CLASSES.find((c) => c.key === key) as ExportClass);
  alias('healthy_corn', 'healthy');
  alias('healthy_leaf', 'healthy');
  // The class was renamed in the database (database/rename_common_to_southern_rust.sql);
  // scans saved before that migration may still carry the old name.
  alias('common_rust', 'southern_rust');
  return map;
})();

/**
 * The export class a label means, or undefined when it is none of the 4
 * (null, '', 'not_corn', a typo, ...). Case, spaces, hyphens and
 * underscores do not matter, so "Gray Leaf Spot" and "gray_leaf_spot" are
 * the same class.
 */
export function findExportClass(classLabel: string | null | undefined): ExportClass | undefined {
  if (typeof classLabel !== 'string') return undefined;
  return CLASS_BY_SPELLING.get(compactLabel(classLabel));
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
  /** detections.predicted_class: what the model said. */
  predictedClass: string | null;
  /**
   * class_label of the diseases row the scan points at (detections.disease_id)
   * - the link the Detections page uses to tell healthy from diseased. Only
   * a fallback, for a predictedClass that is not recognisable.
   */
  diseaseClass?: string | null;
  reviewStatus: ReviewStatus;
  correctedClass: string | null;
  confidence: number;
}

/** A scan that goes in the export. */
export interface IncludedScan {
  status: 'included';
  /** The folder the photo goes in: the scan's FINAL label. */
  exportClass: ExportClass;
  /** A CAO reviewer confirmed or corrected it. */
  reviewed: boolean;
  /** The class a reviewer settled on (the corrected one if it was changed); null if not reviewed. */
  reviewedClass: ExportClass | null;
  /** The model's own prediction, if it is one of the 4 (it can differ from exportClass when a reviewer corrected it). */
  modelClass: ExportClass | undefined;
}

export type ExportOutcome =
  | IncludedScan
  /** Unreviewed, and below the optional Min confidence filter. */
  | { status: 'hidden' }
  /** The final label is not one of the 4 classes, so there is no folder for it. */
  | { status: 'unmapped'; reason: string };

/**
 * THE rule for what goes in the export. Every number the admin page shows,
 * every ZIP, metadata.csv and the photo viewer are built from this one
 * function, so they cannot disagree.
 *
 * A scan's FINAL label (= its folder) is:
 *  - the CAO reviewer's label if a reviewer confirmed or corrected it (the
 *    corrected class if it was changed);
 *  - otherwise the model's predicted label, whatever its confidence.
 * Labels are matched forgivingly (see findExportClass): "Gray Leaf Spot" and
 * "gray_leaf_spot" are the same class. If the model's label is unreadable but
 * the scan still points at a disease (disease_id), that disease's class is
 * used - the same link the Detections page uses.
 *
 * Outcomes:
 *  - included: goes in the folder of its final label.
 *  - unmapped: the final label is not one of the 4 (e.g. a typo, or a
 *    reviewer's correction that is not a class). There is no honest folder
 *    for it, so it is reported (never silently dropped) - nothing is guessed.
 *  - hidden: ONLY when the optional `minConfidence` is set, an UNREVIEWED
 *    scan below it. Reviewed scans are never hidden.
 */
export function decideExport(scan: ScanForExport, minConfidence?: number): ExportOutcome {
  const corrected = scan.reviewStatus === 'corrected';
  const reviewed = corrected || scan.reviewStatus === 'confirmed';

  const modelClass = findExportClass(scan.predictedClass) ?? findExportClass(scan.diseaseClass);
  const exportClass = corrected ? findExportClass(scan.correctedClass) : modelClass;

  if (!exportClass) {
    return {
      status: 'unmapped',
      reason: corrected
        ? `the reviewer's corrected class ${JSON.stringify(scan.correctedClass)} is not one of the 4 classes`
        : `the model's label ${JSON.stringify(scan.predictedClass)} is not one of the 4 classes`,
    };
  }

  // Written as !(x >= y) so a missing / NaN confidence is hidden by the filter, never let through it.
  if (!reviewed && minConfidence !== undefined && !(scan.confidence >= minConfidence)) {
    return { status: 'hidden' };
  }

  return {
    status: 'included',
    exportClass,
    reviewed,
    reviewedClass: reviewed ? exportClass : null,
    modelClass,
  };
}

/**
 * Splits scans into the ones that go in the export (each with its outcome),
 * the ones hidden by Min confidence, and the unmapped ones.
 * included + hiddenByConfidence + unmapped always equals scans.length.
 */
export function partitionScans<T extends ScanForExport>(
  scans: readonly T[],
  minConfidence?: number
): {
  included: { scan: T; decision: IncludedScan }[];
  hiddenByConfidence: number;
  unmapped: { scan: T; reason: string }[];
} {
  const included: { scan: T; decision: IncludedScan }[] = [];
  const unmapped: { scan: T; reason: string }[] = [];
  let hiddenByConfidence = 0;

  for (const scan of scans) {
    const outcome = decideExport(scan, minConfidence);
    if (outcome.status === 'included') included.push({ scan, decision: outcome });
    else if (outcome.status === 'hidden') hiddenByConfidence += 1;
    else unmapped.push({ scan, reason: outcome.reason });
  }
  return { included, hiddenByConfidence, unmapped };
}

/** "12, 45, 88" - at most `max` ids, then "(+N more)". For log lines and notes. */
export function formatIds(ids: readonly number[], max = 100): string {
  const shown = ids.slice(0, max).join(', ');
  return ids.length > max ? `${shown} (+${ids.length - max} more)` : shown;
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

/**
 * "Download Photos" calls for the CAO admin platform.
 *
 * The counts come from a normal API call. The ZIP itself is NOT fetched
 * with fetch(): that would hold the whole file in the browser's memory.
 * Instead the page opens the download URL and the browser streams it to
 * disk - which is why the URL carries the login token (a plain navigation
 * cannot send an Authorization header; /uploads works the same way).
 */

import { api, getToken } from './api';
import { mediaUrl } from './media';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL as string;

export interface PhotoFilters {
  /** Inclusive scan-date range, 'YYYY-MM-DD'. */
  from?: string;
  to?: string;
  barangay?: string;
  /**
   * OPTIONAL. When set (0-100), unreviewed photos below it are hidden;
   * reviewed photos always stay. Leave it out for "Any" - every detection.
   */
  minConfidence?: number;
  /** Only photos a farmer attached to a CAO report. */
  reportedOnly: boolean;
}

export interface PhotoGroup {
  /** class_label, e.g. 'southern_rust'. */
  key: string;
  label: string;
  /** The folder name inside the ZIP. */
  folder: string;
  count: number;
  /** Size of the photo files that exist on the server. */
  bytes: number;
  /** Photos on record whose file is gone (skipped in the ZIP). */
  missing: number;
}

export interface PhotoSummary {
  /** Photos in the 4 folders (what "Download All" contains). */
  total: number;
  totalBytes: number;
  /** Detections in the folders whose photo FILE is gone from the server (counted in the folders, skipped in the ZIP). */
  missing: number;
  /** Unreviewed photos hidden by the optional Min confidence. Always 0 when that filter is empty. */
  hiddenByConfidence: number;
  /** Detections whose label is none of the 4 classes: in NO folder (the server log lists them). */
  unmapped: number;
  /** The first few scan ids of `unmapped`. */
  unmappedIds: number[];
  /** Detections filed in a different healthy / disease group than the Detections page counts them in (CAO re-labelled them). */
  countedDifferently: number;
  /**
   * What the Detections page shows for the same From / To / Barangay.
   * null when "only photos attached to a CAO report" is on (Detections has no such filter).
   */
  detections: { total: number; healthy: number; diseased: number } | null;
  /** Most photos one ZIP may hold (set on the server). */
  maxPhotos: number;
  /** The Min confidence the server applied to unreviewed photos; null = not set ("Any"). */
  minConfidence: number | null;
  /** Always the same 4 folders, even when one is empty. */
  groups: PhotoGroup[];
}

function filterParams(filters: PhotoFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.barangay) params.set('barangay', filters.barangay);
  // Empty = "Any": the parameter is not sent at all.
  if (filters.minConfidence !== undefined) params.set('minConfidence', String(filters.minConfidence));
  if (filters.reportedOnly) params.set('reportedOnly', '1');
  return params;
}

/** GET /api/photo-export/summary - photo count and size per disease folder. */
export function getPhotoSummary(filters: PhotoFilters): Promise<PhotoSummary> {
  return api.get<PhotoSummary>(`/photo-export/summary?${filterParams(filters)}`);
}

export type ReviewStatus = 'unreviewed' | 'confirmed' | 'corrected';

/** One photo in the "view photos" modal. */
export interface FolderPhoto {
  /** The scan id. */
  id: number;
  /** Admin-only image route (a path on the backend - turn it into a URL with photoImageSrc). */
  imageUrl: string;
  /** The name this photo has inside the ZIP. */
  fileName: string;
  /** The photo's final label = its folder (a CAO correction wins). */
  label: string;
  classLabel: string;
  /** What the model predicted, even if a reviewer changed it. */
  predictedLabel: string | null;
  predictedClass: string;
  /** 0-100. */
  confidence: number;
  /** ISO 8601. */
  detectedAt: string;
  barangay: string | null;
  farmerId: number;
  reviewStatus: ReviewStatus;
  /** Only when a reviewer corrected it: the model's original label. */
  correctedFrom: string | null;
  /** false = the image file is gone from the server. */
  fileAvailable: boolean;
}

export interface FolderPage {
  key: string | null;
  label: string | null;
  folder: string | null;
  /** Every photo in the folder under these filters - equals the count in the table. */
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
  /** The optional Min confidence applied to unreviewed photos; null = not set. */
  minConfidence: number | null;
  photos: FolderPhoto[];
}

/** How many photos the modal loads per page. */
export const FOLDER_PAGE_SIZE = 24;

/**
 * GET /api/photo-export/folder/:folder - one page of the photos in one
 * folder. Same filters as the summary and the ZIP, so the numbers agree.
 * `folderKey` is a PhotoGroup.key.
 */
export function getFolderPhotos(
  filters: PhotoFilters,
  folderKey: string,
  page: number
): Promise<FolderPage> {
  const params = filterParams(filters);
  params.set('page', String(page));
  params.set('limit', String(FOLDER_PAGE_SIZE));
  return api.get<FolderPage>(`/photo-export/folder/${encodeURIComponent(folderKey)}?${params}`);
}

/** A URL an <img> can load (the login token rides along as ?token=, like /uploads). */
export function photoImageSrc(photo: Pick<FolderPhoto, 'imageUrl'>): string | null {
  return mediaUrl(photo.imageUrl);
}

/**
 * The URL that streams the ZIP. `disease` is a PhotoGroup.key, or 'all'
 * for every folder.
 */
export function photoDownloadUrl(filters: PhotoFilters, disease: string): string {
  const params = filterParams(filters);
  params.set('disease', disease);
  const token = getToken();
  if (token) params.set('token', token);
  return `${API_BASE_URL}/photo-export/download?${params}`;
}

/**
 * Starts a browser download of `url` without leaving the page (the
 * server answers with Content-Disposition: attachment).
 */
export function startBrowserDownload(url: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/** 1536 -> "1.5 KB", 734003200 -> "700 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

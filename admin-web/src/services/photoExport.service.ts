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

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL as string;

export interface PhotoFilters {
  /** Inclusive scan-date range, 'YYYY-MM-DD'. */
  from?: string;
  to?: string;
  barangay?: string;
  /** Leave out photos below this confidence (0-100). */
  minConfidence?: number;
  /** Unreviewed photos below this (0-100) go to the Unknown folder. */
  threshold: number;
  /** Only photos a farmer attached to a CAO report. */
  reportedOnly: boolean;
}

export interface PhotoGroup {
  /** class_label, or 'unknown'. */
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
  total: number;
  totalBytes: number;
  missing: number;
  /** Most photos one ZIP may hold (set on the server). */
  maxPhotos: number;
  lowConfidenceThreshold: number;
  groups: PhotoGroup[];
}

function filterParams(filters: PhotoFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);
  if (filters.barangay) params.set('barangay', filters.barangay);
  if (filters.minConfidence !== undefined) {
    params.set('minConfidence', String(filters.minConfidence));
  }
  params.set('threshold', String(filters.threshold));
  if (filters.reportedOnly) params.set('reportedOnly', '1');
  return params;
}

/** GET /api/photo-export/summary - photo count and size per disease folder. */
export function getPhotoSummary(filters: PhotoFilters): Promise<PhotoSummary> {
  return api.get<PhotoSummary>(`/photo-export/summary?${filterParams(filters)}`);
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

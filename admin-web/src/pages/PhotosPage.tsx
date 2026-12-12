/**
 * Download Photos page for the CAO admin platform.
 *
 * Route: /photos
 *
 * Packs the leaf photos farmers took into a ZIP with one folder per
 * disease (plus a metadata.csv), so they can be reused - for retraining
 * the model or for documentation. The page shows how many photos and how
 * many MB each folder holds BEFORE anything is downloaded; the download
 * itself is streamed by the browser (see services/photoExport.service.ts).
 */

import { useEffect, useMemo, useState } from 'react';

import { AdminLayout } from '../components/layout/AdminLayout';
import { ApiError } from '../services/api';
import * as farmerService from '../services/farmer.service';
import {
  formatBytes,
  getPhotoSummary,
  photoDownloadUrl,
  startBrowserDownload,
  type PhotoFilters,
  type PhotoGroup,
  type PhotoSummary,
} from '../services/photoExport.service';

const DEFAULT_THRESHOLD = '70';

const INPUT =
  'rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-700 focus:border-leaf-500 focus:outline-none';

/** How long the button keeps saying "Starting download…" - the browser takes over after that. */
const STARTING_MS = 3500;

/** '' -> undefined (not set); '0'..'100' -> number; anything else -> null (invalid). */
function parsePercent(text: string): number | undefined | null {
  if (text.trim() === '') return undefined;
  const value = Number(text);
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
}

function plural(count: number, word: string): string {
  return `${count.toLocaleString('en-US')} ${word}${count === 1 ? '' : 's'}`;
}

export function PhotosPage() {
  // ---------- Filter inputs ----------
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [barangay, setBarangay] = useState('');
  const [minConfidenceText, setMinConfidenceText] = useState('');
  const [thresholdText, setThresholdText] = useState(DEFAULT_THRESHOLD);
  const [reportedOnly, setReportedOnly] = useState(false);

  const [barangays, setBarangays] = useState<string[]>([]);

  // ---------- Data ----------
  const [summary, setSummary] = useState<PhotoSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // ---------- Download state ----------
  /** 'all' or a group key while a download is being set up. */
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    farmerService
      .listBarangays()
      .then(setBarangays)
      .catch(() => setBarangays([]));
  }, []);

  const minConfidence = parsePercent(minConfidenceText);
  const threshold = parsePercent(thresholdText);
  const dateOrderBad = !!from && !!to && from > to;

  const inputProblem: string | null = dateOrderBad
    ? '"From" is after "To".'
    : minConfidence === null
      ? 'Min confidence must be a number from 0 to 100.'
      : threshold === null || threshold === undefined
        ? 'The low-confidence limit must be a number from 0 to 100.'
        : null;

  // null while an input is invalid, so nothing is requested with bad values.
  const filters = useMemo<PhotoFilters | null>(() => {
    if (inputProblem || threshold === null || threshold === undefined || minConfidence === null) {
      return null;
    }
    return {
      from: from || undefined,
      to: to || undefined,
      barangay: barangay || undefined,
      minConfidence,
      threshold,
      reportedOnly,
    };
  }, [inputProblem, from, to, barangay, minConfidence, threshold, reportedOnly]);

  // Reload the counts whenever the filters change (a short pause lets
  // someone finish typing a number first). `cancelled` drops the answer
  // of a request that a newer filter change has already replaced.
  useEffect(() => {
    if (!filters) {
      setSummary(null);
      setIsLoading(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setErrorMessage(null);
    setNotice(null);

    const timer = setTimeout(() => {
      getPhotoSummary(filters)
        .then((data) => {
          if (!cancelled) setSummary(data);
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          setSummary(null);
          setErrorMessage(error instanceof ApiError ? error.message : 'Could not load the photo counts.');
        })
        .finally(() => {
          if (!cancelled) setIsLoading(false);
        });
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [filters]);

  function resetFilters() {
    setFrom('');
    setTo('');
    setBarangay('');
    setMinConfidenceText('');
    setThresholdText(DEFAULT_THRESHOLD);
    setReportedOnly(false);
  }

  const filtersAreDefault =
    !from && !to && !barangay && !minConfidenceText && thresholdText === DEFAULT_THRESHOLD && !reportedOnly;

  /**
   * Re-checks the counts right before downloading (so the answer is fresh
   * and a lapsed login shows up here as a message, not as a JSON page),
   * then hands the URL to the browser.
   */
  async function handleDownload(key: string) {
    if (!filters || busyKey) return;
    setBusyKey(key);
    setErrorMessage(null);
    setNotice(null);

    try {
      const fresh = await getPhotoSummary(filters);
      setSummary(fresh);

      const count =
        key === 'all' ? fresh.total : (fresh.groups.find((group) => group.key === key)?.count ?? 0);
      if (count === 0) {
        throw new Error('No photos match these filters any more.');
      }
      if (count > fresh.maxPhotos) {
        throw new Error(
          `That is ${plural(count, 'photo')} - one ZIP can hold ${fresh.maxPhotos.toLocaleString('en-US')}. ` +
            'Narrow the date range or barangay, or download one disease at a time.'
        );
      }

      startBrowserDownload(photoDownloadUrl(filters, key));
      setNotice(
        `Download started (${plural(count, 'photo')}). Watch your browser's download bar - ` +
          'a large ZIP can take a few minutes to finish.'
      );
      await new Promise((resolve) => setTimeout(resolve, STARTING_MS));
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'The download could not be started.');
    } finally {
      setBusyKey(null);
    }
  }

  const overLimit = !!summary && summary.total > summary.maxPhotos;
  const canDownloadAll = !!summary && summary.total > 0 && !overLimit && !busyKey;

  return (
    <AdminLayout title="Download Photos">
      <div className="mx-auto max-w-5xl">
        <p className="text-sm text-gray-500">
          Photos farmers captured in the app, sorted into one folder per disease. Each ZIP also has a{' '}
          <span className="font-medium text-gray-700">metadata.csv</span> (scan, disease, confidence, date,
          barangay, farmer ID). Use it to retrain the model or for documentation.
        </p>

        {/* ---------- Filters ---------- */}
        <div className="mt-4 rounded-xl border border-gray-200 bg-white p-4">
          <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
            <label className="text-xs font-medium text-gray-500">
              From
              <input
                type="date"
                value={from}
                max={to || undefined}
                onChange={(e) => setFrom(e.target.value)}
                className={`${INPUT} mt-1 block`}
              />
            </label>

            <label className="text-xs font-medium text-gray-500">
              To
              <input
                type="date"
                value={to}
                min={from || undefined}
                onChange={(e) => setTo(e.target.value)}
                className={`${INPUT} mt-1 block`}
              />
            </label>

            <label className="text-xs font-medium text-gray-500">
              Barangay
              <select
                value={barangay}
                onChange={(e) => setBarangay(e.target.value)}
                className={`${INPUT} mt-1 block`}
              >
                <option value="">All barangays</option>
                {barangays.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs font-medium text-gray-500">
              Min confidence (%)
              <input
                type="number"
                min={0}
                max={100}
                inputMode="decimal"
                placeholder="Any"
                value={minConfidenceText}
                onChange={(e) => setMinConfidenceText(e.target.value)}
                className={`${INPUT} mt-1 block w-28`}
              />
            </label>

            <label className="text-xs font-medium text-gray-500">
              Low-confidence limit (%)
              <input
                type="number"
                min={0}
                max={100}
                inputMode="decimal"
                value={thresholdText}
                onChange={(e) => setThresholdText(e.target.value)}
                className={`${INPUT} mt-1 block w-28`}
              />
            </label>

            <label className="flex items-center gap-2 pb-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={reportedOnly}
                onChange={(e) => setReportedOnly(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 accent-leaf-600"
              />
              Only photos attached to a CAO report
            </label>

            {!filtersAreDefault && (
              <button
                type="button"
                onClick={resetFilters}
                className="rounded-md px-2 py-1.5 text-xs font-medium text-leaf-700 hover:bg-leaf-100"
              >
                Reset filters
              </button>
            )}
          </div>

          <p className="mt-3 text-xs text-gray-400">
            <span className="font-medium text-gray-500">Min confidence</span> leaves out photos below it
            entirely. <span className="font-medium text-gray-500">Low-confidence limit</span> keeps them, but
            files an unreviewed photo below it under Unknown_or_Low_Confidence. Photos a CAO reviewer confirmed
            or corrected always go under their label (the corrected one, if it was changed).
          </p>

          {inputProblem && <p className="mt-2 text-sm text-red-600">{inputProblem}</p>}
        </div>

        {/* ---------- Messages ---------- */}
        {errorMessage && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {errorMessage}
          </div>
        )}

        {notice && (
          <div className="mt-4 rounded-lg border border-leaf-200 bg-leaf-50 px-4 py-3 text-sm text-leaf-800">
            {notice}
          </div>
        )}

        {overLimit && summary && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            This selection has {plural(summary.total, 'photo')}, more than the{' '}
            {summary.maxPhotos.toLocaleString('en-US')} one ZIP can hold. Narrow the date range or barangay,
            or download one disease at a time.
          </div>
        )}

        {!!summary && summary.missing > 0 && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {plural(summary.missing, 'photo')} {summary.missing === 1 ? 'is' : 'are'} on record but the image
            file is missing on the server. {summary.missing === 1 ? 'It is' : 'They are'} skipped and listed
            in missing_files.txt inside the ZIP.
          </div>
        )}

        {/* ---------- Totals + Download All ---------- */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 py-3">
          <div className="text-sm text-gray-600">
            {isLoading ? (
              <span className="inline-flex items-center gap-2">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-leaf-200 border-t-leaf-600" />
                Counting photos…
              </span>
            ) : summary ? (
              <>
                <span className="text-lg font-semibold text-gray-900">{summary.total.toLocaleString('en-US')}</span>{' '}
                {summary.total === 1 ? 'photo' : 'photos'} in{' '}
                <span className="font-medium text-gray-900">{plural(summary.groups.length, 'folder')}</span>,{' '}
                <span className="font-medium text-gray-900">{formatBytes(summary.totalBytes)}</span>
              </>
            ) : (
              <span className="text-gray-400">—</span>
            )}
          </div>

          <button
            type="button"
            onClick={() => handleDownload('all')}
            disabled={!canDownloadAll || isLoading}
            title={overLimit ? 'Too many photos for one ZIP - narrow the filters' : undefined}
            className="rounded-lg bg-leaf-600 px-4 py-2 text-sm font-medium text-white hover:bg-leaf-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busyKey === 'all' ? 'Starting download…' : 'Download All (per-disease folders)'}
          </button>
        </div>

        {/* ---------- One row per disease folder ---------- */}
        <div className="mt-4 overflow-hidden rounded-xl border border-gray-200 bg-white">
          {isLoading ? (
            <div className="flex items-center justify-center py-16">
              <div className="h-8 w-8 animate-spin rounded-full border-4 border-leaf-200 border-t-leaf-600" />
            </div>
          ) : !summary || summary.groups.length === 0 ? (
            <p className="py-16 text-center text-sm text-gray-400">
              {summary ? 'No photos match these filters.' : 'Fix the filters above to see photos.'}
            </p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50 text-xs uppercase tracking-wide text-gray-400">
                  <th className="px-4 py-3 font-medium">Disease folder</th>
                  <th className="px-4 py-3 text-right font-medium">Photos</th>
                  <th className="px-4 py-3 text-right font-medium">Size</th>
                  <th className="px-4 py-3 text-right font-medium">
                    <span className="sr-only">Download</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {summary.groups.map((group) => (
                  <GroupRow
                    key={group.key}
                    group={group}
                    maxPhotos={summary.maxPhotos}
                    threshold={summary.lowConfidenceThreshold}
                    busy={busyKey === group.key}
                    disabled={!!busyKey}
                    onDownload={() => handleDownload(group.key)}
                  />
                ))}
              </tbody>
            </table>
          )}
        </div>

        <p className="mt-3 text-xs text-gray-400">
          ZIPs are streamed straight from the server, so they start downloading immediately. The ZIP is about
          the same size as the photos (they are already compressed).
        </p>
      </div>
    </AdminLayout>
  );
}

function GroupRow({
  group,
  maxPhotos,
  threshold,
  busy,
  disabled,
  onDownload,
}: {
  group: PhotoGroup;
  maxPhotos: number;
  threshold: number;
  busy: boolean;
  disabled: boolean;
  onDownload: () => void;
}) {
  const tooMany = group.count > maxPhotos;

  return (
    <tr className="border-b border-gray-100 last:border-0 hover:bg-gray-50">
      <td className="px-4 py-3">
        <p className="font-medium text-gray-900">{group.label}</p>
        <p className="font-mono text-xs text-gray-400">{group.folder}/</p>
        {group.key === 'unknown' && (
          <p className="mt-0.5 text-xs text-gray-400">
            No usable label, or not yet reviewed and below {threshold}% confidence.
          </p>
        )}
      </td>

      <td className="px-4 py-3 text-right tabular-nums text-gray-700">
        {group.count.toLocaleString('en-US')}
        {group.missing > 0 && (
          <span
            className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-700"
            title="Image file missing on the server - skipped in the ZIP"
          >
            {group.missing} missing
          </span>
        )}
      </td>

      <td className="px-4 py-3 text-right tabular-nums text-gray-700">{formatBytes(group.bytes)}</td>

      <td className="px-4 py-3 text-right">
        <button
          type="button"
          onClick={onDownload}
          disabled={disabled || tooMany}
          title={tooMany ? 'Too many photos for one ZIP - narrow the filters' : undefined}
          className="rounded-lg border border-leaf-600 px-3 py-1.5 text-xs font-medium text-leaf-700 hover:bg-leaf-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? 'Starting download…' : 'Download'}
        </button>
      </td>
    </tr>
  );
}

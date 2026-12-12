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

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';

import { AdminLayout } from '../components/layout/AdminLayout';
import { PhotoFolderModal } from '../components/PhotoFolderModal';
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

/** Default "Min confidence" (%). Matches the server's default. */
const DEFAULT_MIN_CONFIDENCE = '70';

const INPUT =
  'rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-700 focus:border-leaf-500 focus:outline-none';

/** How long the button keeps saying "Starting download…" - the browser takes over after that. */
const STARTING_MS = 3500;

/** '0'..'100' -> number; blank or anything else -> null (invalid). */
function parsePercent(text: string): number | null {
  if (text.trim() === '') return null;
  const value = Number(text);
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
}

/**
 * The Detections page showing the photos this page leaves out: the same
 * dates and barangay, scans no CAO reviewer has checked yet, with confidence
 * below Min confidence. (The "attached to a CAO report" box is not a
 * Detections filter, so it is not carried over.)
 */
function leftOutDetectionsLink(filters: PhotoFilters | null): string {
  const params = new URLSearchParams();
  if (filters?.from) params.set('from', filters.from);
  if (filters?.to) params.set('to', filters.to);
  if (filters?.barangay) params.set('barangay', filters.barangay);
  params.set('review', 'unreviewed');
  if (filters) params.set('confidenceBelow', String(filters.minConfidence));
  return `/detections?${params}`;
}

function plural(count: number, word: string): string {
  return `${count.toLocaleString('en-US')} ${word}${count === 1 ? '' : 's'}`;
}

export function PhotosPage() {
  // ---------- Filter inputs ----------
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [barangay, setBarangay] = useState('');
  const [minConfidenceText, setMinConfidenceText] = useState(DEFAULT_MIN_CONFIDENCE);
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

  // ---------- "View photos" modal ----------
  // The filters are captured when the modal opens, so it lists exactly the
  // photos the clicked count was made from.
  const [viewing, setViewing] = useState<{ group: PhotoGroup; filters: PhotoFilters } | null>(null);
  const closeViewing = useCallback(() => setViewing(null), []);

  function openFolder(group: PhotoGroup) {
    if (!filters) return;
    // Start the modal's footer clean: the page's messages are hidden behind it.
    setNotice(null);
    setErrorMessage(null);
    setViewing({ group, filters });
  }

  useEffect(() => {
    farmerService
      .listBarangays()
      .then(setBarangays)
      .catch(() => setBarangays([]));
  }, []);

  const minConfidence = parsePercent(minConfidenceText);
  const dateOrderBad = !!from && !!to && from > to;

  const inputProblem: string | null = dateOrderBad
    ? '"From" is after "To".'
    : minConfidence === null
      ? 'Min confidence must be a number from 0 to 100.'
      : null;

  const validFilters = useMemo<PhotoFilters | null>(() => {
    if (minConfidence === null) return null;
    return {
      from: from || undefined,
      to: to || undefined,
      barangay: barangay || undefined,
      minConfidence,
      reportedOnly,
    };
  }, [from, to, barangay, minConfidence, reportedOnly]);

  // null while an input is invalid, so nothing is requested with bad values.
  const filters = dateOrderBad ? null : validFilters;

  const detectionsLink = leftOutDetectionsLink(filters);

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
    setMinConfidenceText(DEFAULT_MIN_CONFIDENCE);
    setReportedOnly(false);
  }

  const filtersAreDefault =
    !from && !to && !barangay && minConfidenceText === DEFAULT_MIN_CONFIDENCE && !reportedOnly;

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
                value={minConfidenceText}
                onChange={(e) => setMinConfidenceText(e.target.value)}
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
            <span className="font-medium text-gray-500">Min confidence</span> applies only to photos no CAO
            reviewer has checked yet: they are included only if the model was at least this sure. Photos a
            reviewer confirmed or corrected are always included, under their final label (the corrected one, if
            it was changed).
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

            {!isLoading && !!summary && summary.leftOut > 0 && (
              <p className="mt-1 text-xs text-gray-400">
                {plural(summary.leftOut, 'photo')} left out (unreviewed below {summary.minConfidence}% or no
                usable label). Review {summary.leftOut === 1 ? 'it' : 'them'} in{' '}
                <Link
                  to={detectionsLink}
                  className="font-medium text-leaf-700 underline underline-offset-2 hover:text-leaf-800"
                >
                  Detections
                </Link>{' '}
                to include {summary.leftOut === 1 ? 'it' : 'them'}.
              </p>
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
          ) : !summary ? (
            <p className="py-16 text-center text-sm text-gray-400">Fix the filters above to see photos.</p>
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
                    busy={busyKey === group.key}
                    disabled={!!busyKey}
                    onDownload={() => handleDownload(group.key)}
                    onView={() => openFolder(group)}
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

      {viewing && (
        <PhotoFolderModal
          group={viewing.group}
          filters={viewing.filters}
          onClose={closeViewing}
          onDownload={() => handleDownload(viewing.group.key)}
          downloadStarting={busyKey === viewing.group.key}
          downloadLocked={!!busyKey}
          downloadBlockedReason={
            summary && viewing.group.count > summary.maxPhotos
              ? `Too many photos for one ZIP (limit ${summary.maxPhotos.toLocaleString('en-US')}) - narrow the filters.`
              : null
          }
          downloadError={errorMessage}
          downloadNotice={notice}
        />
      )}
    </AdminLayout>
  );
}

function GroupRow({
  group,
  maxPhotos,
  busy,
  disabled,
  onDownload,
  onView,
}: {
  group: PhotoGroup;
  maxPhotos: number;
  busy: boolean;
  disabled: boolean;
  onDownload: () => void;
  onView: () => void;
}) {
  const tooMany = group.count > maxPhotos;

  return (
    <tr className="border-b border-gray-100 last:border-0 hover:bg-gray-50">
      <td className="px-4 py-3">
        <p className="font-medium text-gray-900">{group.label}</p>
        <p className="font-mono text-xs text-gray-400">{group.folder}/</p>
      </td>

      <td className="px-4 py-3 text-right tabular-nums text-gray-700">
        {group.count > 0 ? (
          // Opens the folder's photos. Nothing to open for an empty folder, so
          // a 0 stays plain text.
          <button
            type="button"
            onClick={onView}
            aria-label={`View ${group.count.toLocaleString('en-US')} ${group.count === 1 ? 'photo' : 'photos'} in ${group.label}`}
            className="cursor-pointer rounded-full px-2.5 py-0.5 font-medium text-leaf-700 underline-offset-2 hover:bg-leaf-100 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-leaf-500"
          >
            {group.count.toLocaleString('en-US')}
          </button>
        ) : (
          group.count.toLocaleString('en-US')
        )}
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
          disabled={disabled || tooMany || group.count === 0}
          title={
            tooMany
              ? 'Too many photos for one ZIP - narrow the filters'
              : group.count === 0
                ? 'No photos in this folder'
                : undefined
          }
          className="rounded-lg border border-leaf-600 px-3 py-1.5 text-xs font-medium text-leaf-700 hover:bg-leaf-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? 'Starting download…' : 'Download'}
        </button>
      </td>
    </tr>
  );
}

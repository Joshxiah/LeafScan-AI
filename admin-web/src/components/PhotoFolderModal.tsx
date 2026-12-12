/**
 * "View photos" modal for the Download Photos page.
 *
 * Opens when a folder's photo count is clicked and shows the photos that
 * are in that folder under the page's current filters - the same photos
 * the ZIP for that folder contains. The list comes from
 * GET /api/photo-export/folder/:folder, which uses the same filter and
 * folder rules as the counts, so the total shown here is the count in the
 * table.
 *
 *  - a responsive grid of lazy-loaded thumbnails, "Load more" for the rest
 *  - click a thumbnail for a larger preview with every detail and
 *    previous / next (buttons, or the left / right arrow keys)
 *  - "Download this folder" reuses the page's per-folder ZIP download
 *  - closes on X, Esc or a click on the backdrop; keyboard focus stays
 *    inside it and the page behind does not scroll while it is open
 */

import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

import { ApiError } from '../services/api';
import {
  formatBytes,
  getFolderPhotos,
  photoImageSrc,
  type FolderPhoto,
  type PhotoFilters,
  type PhotoGroup,
} from '../services/photoExport.service';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const SKELETON_COUNT = 8;

// ------------------------------------------------------------
// Formatting
// ------------------------------------------------------------

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-PH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** 'YYYY-MM-DD' (a plain calendar day, as typed in the filter) -> "Dec 10, 2026". */
function formatDay(day: string): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString('en-PH', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/** 87.34 -> "87.3%", 87 -> "87%". */
function formatPercent(value: number): string {
  return `${Number(value.toFixed(1))}%`;
}

function plural(count: number, word: string): string {
  return `${count.toLocaleString('en-US')} ${word}${count === 1 ? '' : 's'}`;
}

/** The active filters as one short line, so the admin knows what they are looking at. */
function describeFilters(filters: PhotoFilters): string {
  const parts: string[] = [];

  if (filters.from && filters.to) parts.push(`${formatDay(filters.from)} – ${formatDay(filters.to)}`);
  else if (filters.from) parts.push(`From ${formatDay(filters.from)}`);
  else if (filters.to) parts.push(`Up to ${formatDay(filters.to)}`);
  else parts.push('All dates');

  parts.push(filters.barangay ? `Barangay: ${filters.barangay}` : 'All barangays');
  // Min confidence is optional: say nothing about it unless it is set.
  if (filters.minConfidence !== undefined) {
    parts.push(`Min confidence ${filters.minConfidence}% (unreviewed photos)`);
  }
  if (filters.reportedOnly) parts.push('Only photos attached to a CAO report');

  return parts.join(' · ');
}

function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Could not load the photos.';
}

// ------------------------------------------------------------
// The modal
// ------------------------------------------------------------

interface PhotoFolderModalProps {
  group: PhotoGroup;
  /** The filters the table was counted with - the modal lists exactly those photos. */
  filters: PhotoFilters;
  onClose: () => void;
  /** Starts the folder's ZIP download (the page's own preflight + download). */
  onDownload: () => void;
  /** This folder's download is being set up. */
  downloadStarting: boolean;
  /** Some download is being set up, so another cannot start yet. */
  downloadLocked: boolean;
  /** Why this folder cannot be downloaded as one ZIP (too many photos), or null. */
  downloadBlockedReason: string | null;
  /** Result of the last download attempt, shown in the footer (the page is hidden behind the modal). */
  downloadError: string | null;
  downloadNotice: string | null;
}

export function PhotoFolderModal({
  group,
  filters,
  onClose,
  onDownload,
  downloadStarting,
  downloadLocked,
  downloadBlockedReason,
  downloadError,
  downloadNotice,
}: PhotoFolderModalProps) {
  const titleId = useId();
  const descriptionId = useId();

  const panelRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLUListElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const lightboxRef = useRef<HTMLDivElement>(null);
  const backdropPressed = useRef(false);

  // ---------- Photos, a page at a time ----------
  const [photos, setPhotos] = useState<FolderPhoto[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [firstError, setFirstError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const nextPage = useRef(2);
  const loadingMoreNow = useRef(false);
  /** Bumped whenever the list is reloaded or the modal closes, so an old answer is dropped. */
  const generation = useRef(0);

  // First page. Runs on open and on "Retry".
  useEffect(() => {
    const run = ++generation.current;

    getFolderPhotos(filters, group.key, 1)
      .then((data) => {
        if (run !== generation.current) return;
        setPhotos(data.photos);
        setTotal(data.total);
        setHasMore(data.hasMore);
        nextPage.current = 2;
        setPhase('ready');
      })
      .catch((error: unknown) => {
        if (run !== generation.current) return;
        setFirstError(errorText(error));
        setPhase('error');
      });

    return () => {
      generation.current += 1;
    };
  }, [filters, group.key, retryCount]);

  const loadMore = useCallback(() => {
    if (loadingMoreNow.current || !hasMore) return;
    loadingMoreNow.current = true;
    setLoadingMore(true);
    setMoreError(null);
    const run = generation.current;

    getFolderPhotos(filters, group.key, nextPage.current)
      .then((data) => {
        if (run !== generation.current) return;
        // A scan arriving between two pages can repeat a photo: keep each once.
        setPhotos((current) => {
          const seen = new Set(current.map((photo) => photo.id));
          return [...current, ...data.photos.filter((photo) => !seen.has(photo.id))];
        });
        setTotal(data.total);
        setHasMore(data.hasMore);
        nextPage.current += 1;
      })
      .catch((error: unknown) => {
        if (run === generation.current) setMoreError(errorText(error));
      })
      .finally(() => {
        loadingMoreNow.current = false;
        if (run === generation.current) setLoadingMore(false);
      });
  }, [filters, group.key, hasMore]);

  function retryFirstPage() {
    setPhase('loading');
    setFirstError(null);
    setRetryCount((n) => n + 1);
  }

  // ---------- Preview (lightbox) ----------
  const [viewIndex, setViewIndex] = useState<number | null>(null);
  const lastViewed = useRef<number | null>(null);

  // The next photos are fetched a little before the admin reaches the end.
  useEffect(() => {
    if (viewIndex === null || !hasMore || loadingMore || moreError) return;
    if (viewIndex >= photos.length - 3) loadMore();
  }, [viewIndex, photos.length, hasMore, loadingMore, moreError, loadMore]);

  // Closing the preview hands the focus back to the thumbnail that was open.
  useEffect(() => {
    if (viewIndex === null && lastViewed.current !== null) {
      gridRef.current
        ?.querySelector<HTMLElement>(`[data-photo-index="${lastViewed.current}"]`)
        ?.focus();
    }
    lastViewed.current = viewIndex;
  }, [viewIndex]);

  // ---------- Keyboard: Esc, arrows, and keeping Tab inside ----------
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (viewIndex !== null) setViewIndex(null);
        else onClose();
        return;
      }

      if (viewIndex !== null && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
        event.preventDefault();
        const step = event.key === 'ArrowRight' ? 1 : -1;
        setViewIndex((index) =>
          index === null ? index : Math.min(Math.max(index + step, 0), photos.length - 1)
        );
        return;
      }

      if (event.key !== 'Tab') return;

      // While the preview is open only IT can take focus.
      const scope = viewIndex !== null ? lightboxRef.current : panelRef.current;
      if (!scope) return;
      const focusable = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (focusable.length === 0) {
        event.preventDefault();
        scope.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (!scope.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [viewIndex, photos.length, onClose]);

  // ---------- Focus in on open, back to the opener on close ----------
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    return () => opener?.focus();
  }, []);

  // ---------- Lock the page's scroll while open ----------
  useEffect(() => {
    const { body, documentElement } = document;
    const before = {
      bodyOverflow: body.style.overflow,
      bodyPadding: body.style.paddingRight,
      htmlOverflow: documentElement.style.overflow,
    };
    // Keep the layout from jumping if the page had a scrollbar.
    const scrollbar = window.innerWidth - documentElement.clientWidth;
    if (scrollbar > 0) body.style.paddingRight = `${scrollbar}px`;
    body.style.overflow = 'hidden';
    documentElement.style.overflow = 'hidden';

    return () => {
      body.style.overflow = before.bodyOverflow;
      body.style.paddingRight = before.bodyPadding;
      documentElement.style.overflow = before.htmlOverflow;
    };
  }, []);

  // ---------- Render ----------
  const count = total ?? group.count;
  const downloadDisabled =
    downloadLocked || downloadBlockedReason !== null || count === 0 || phase === 'error';
  const viewing = viewIndex !== null ? photos[viewIndex] : undefined;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4"
      onMouseDown={(event) => {
        backdropPressed.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        // Only a click that STARTED on the backdrop closes it - dragging a
        // text selection out of the dialog must not.
        if (event.target === event.currentTarget && backdropPressed.current) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        className="relative flex h-[90vh] max-h-[52rem] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl outline-none"
      >
        {/* Everything but the preview goes inert while the preview is open. */}
        <div inert={viewIndex !== null} className="flex min-h-0 flex-1 flex-col">
          {/* ---------- Header ---------- */}
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-gray-200 px-5 py-4">
            <div className="min-w-0">
              <h2 id={titleId} className="text-lg font-semibold text-gray-900">
                {group.label}
                <span className="mx-1.5 font-normal text-gray-300">·</span>
                <span className="font-mono text-sm font-normal text-gray-500">{group.folder}/</span>
              </h2>
              <p id={descriptionId} className="mt-0.5 text-sm text-gray-600">
                <span className="font-semibold text-gray-900">{count.toLocaleString('en-US')}</span>{' '}
                {count === 1 ? 'photo' : 'photos'}
              </p>
              <p className="mt-1 text-xs text-gray-400">Filters: {describeFilters(filters)}</p>
            </div>

            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="shrink-0 rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-leaf-500"
            >
              ✕
            </button>
          </div>

          {/* ---------- Photos ---------- */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4">
            {phase === 'loading' && <SkeletonGrid />}

            {phase === 'error' && (
              <div className="flex h-full min-h-48 flex-col items-center justify-center gap-3 text-center">
                <p className="max-w-md text-sm text-red-600">{firstError}</p>
                <button
                  type="button"
                  onClick={retryFirstPage}
                  className="rounded-lg border border-leaf-600 px-4 py-1.5 text-sm font-medium text-leaf-700 hover:bg-leaf-50"
                >
                  Retry
                </button>
              </div>
            )}

            {phase === 'ready' && photos.length === 0 && (
              <div className="flex h-full min-h-48 items-center justify-center">
                <p className="text-sm text-gray-400">No photos match these filters.</p>
              </div>
            )}

            {phase === 'ready' && photos.length > 0 && (
              <>
                <ul
                  ref={gridRef}
                  className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
                >
                  {photos.map((photo, index) => (
                    <li key={photo.id}>
                      <PhotoCard photo={photo} index={index} onOpen={() => setViewIndex(index)} />
                    </li>
                  ))}
                </ul>

                <div className="mt-4 flex flex-col items-center gap-2 pb-1">
                  {moreError && (
                    <p className="text-sm text-red-600" role="alert">
                      {moreError}
                    </p>
                  )}
                  {hasMore ? (
                    <button
                      type="button"
                      onClick={loadMore}
                      disabled={loadingMore}
                      className="inline-flex items-center gap-2 rounded-lg border border-leaf-600 px-4 py-1.5 text-sm font-medium text-leaf-700 hover:bg-leaf-50 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {loadingMore && (
                        <span className="h-4 w-4 animate-spin rounded-full border-2 border-leaf-200 border-t-leaf-600" />
                      )}
                      {loadingMore ? 'Loading…' : moreError ? 'Try again' : 'Load more'}
                    </button>
                  ) : (
                    <p className="text-xs text-gray-400">All {plural(photos.length, 'photo')} shown.</p>
                  )}
                </div>
              </>
            )}
          </div>

          {/* ---------- Footer ---------- */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-gray-200 bg-gray-50 px-5 py-3">
            <div className="min-w-0 text-sm" role="status" aria-live="polite">
              {downloadError ? (
                <span className="text-red-600">{downloadError}</span>
              ) : downloadNotice ? (
                <span className="text-leaf-800">{downloadNotice}</span>
              ) : downloadBlockedReason ? (
                <span className="text-amber-700">{downloadBlockedReason}</span>
              ) : (
                <span className="text-gray-500">
                  {phase === 'ready'
                    ? `Showing ${photos.length.toLocaleString('en-US')} of ${count.toLocaleString('en-US')}`
                    : plural(count, 'photo')}
                  {' · '}
                  {formatBytes(group.bytes)}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
              >
                Close
              </button>
              <button
                type="button"
                onClick={onDownload}
                disabled={downloadDisabled}
                title={downloadBlockedReason ?? undefined}
                className="rounded-lg bg-leaf-600 px-4 py-2 text-sm font-medium text-white hover:bg-leaf-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {downloadStarting ? 'Starting download…' : 'Download this folder'}
              </button>
            </div>
          </div>
        </div>

        {/* ---------- Preview ---------- */}
        {viewing && viewIndex !== null && (
          <Lightbox
            scopeRef={lightboxRef}
            photo={viewing}
            index={viewIndex}
            loadedCount={photos.length}
            total={count}
            hasMore={hasMore}
            loadingMore={loadingMore}
            folder={group.folder}
            onClose={() => setViewIndex(null)}
            onStep={(step) =>
              setViewIndex((index) =>
                index === null ? index : Math.min(Math.max(index + step, 0), photos.length - 1)
              )
            }
          />
        )}
      </div>
    </div>,
    document.body
  );
}

// ------------------------------------------------------------
// Pieces
// ------------------------------------------------------------

function SkeletonGrid() {
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">Loading photos…</span>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" aria-hidden="true">
        {Array.from({ length: SKELETON_COUNT }, (_, i) => (
          <div key={i} className="animate-pulse overflow-hidden rounded-xl border border-gray-100 bg-white">
            <div className="aspect-square w-full bg-gray-100" />
            <div className="space-y-2 px-2.5 py-2.5">
              <div className="h-3 w-2/3 rounded bg-gray-100" />
              <div className="h-3 w-1/2 rounded bg-gray-100" />
              <div className="h-4 w-1/3 rounded bg-gray-100" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ReviewBadge({ photo }: { photo: FolderPhoto }) {
  if (photo.reviewStatus === 'corrected') {
    return (
      <span className="inline-block max-w-full truncate rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-700">
        Corrected from {photo.correctedFrom ?? photo.predictedClass}
      </span>
    );
  }
  if (photo.reviewStatus === 'confirmed') {
    return (
      <span className="inline-block rounded bg-green-50 px-1.5 py-0.5 text-xs font-medium text-green-700">
        Reviewed
      </span>
    );
  }
  return null;
}

/** The photo itself, or a placeholder when the file is gone from the server. */
function Thumbnail({ photo }: { photo: FolderPhoto }) {
  const src = photoImageSrc(photo);
  const [failed, setFailed] = useState(!photo.fileAvailable || !src);
  const [loaded, setLoaded] = useState(false);

  return (
    <div
      className={`relative aspect-square w-full overflow-hidden bg-gray-100 ${
        loaded || failed || !src ? '' : 'animate-pulse'
      }`}
    >
      {failed || !src ? (
        <div className="flex h-full flex-col items-center justify-center gap-1 text-xs text-gray-400">
          <span aria-hidden="true" className="text-2xl">
            🖼️
          </span>
          Image missing
        </div>
      ) : (
        <img
          src={src}
          alt={`${photo.label} leaf photo, scan ${photo.id}`}
          loading="lazy"
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
        />
      )}
    </div>
  );
}

function PhotoCard({
  photo,
  index,
  onOpen,
}: {
  photo: FolderPhoto;
  index: number;
  onOpen: () => void;
}) {
  const confidence = formatPercent(photo.confidence);

  return (
    <button
      type="button"
      data-photo-index={index}
      onClick={onOpen}
      aria-label={`Open photo: ${photo.label}, ${confidence} confidence, ${formatDate(photo.detectedAt)}`}
      className="group block w-full overflow-hidden rounded-xl border border-gray-200 bg-white text-left transition hover:border-leaf-400 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-leaf-500"
    >
      <Thumbnail photo={photo} />

      <div className="space-y-1 px-2.5 py-2">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-semibold tabular-nums text-gray-900">{confidence}</span>
          <span className="text-xs text-gray-500">{formatDate(photo.detectedAt)}</span>
        </div>

        <p className="truncate text-xs text-gray-500" title={photo.barangay ?? undefined}>
          {photo.barangay ?? 'No barangay'}
        </p>

        <ReviewBadge photo={photo} />
      </div>
    </button>
  );
}

// ------------------------------------------------------------
// The larger preview
// ------------------------------------------------------------

function LightboxImage({ photo }: { photo: FolderPhoto }) {
  const src = photoImageSrc(photo);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>(
    photo.fileAvailable && src ? 'loading' : 'failed'
  );

  if (state === 'failed' || !src) {
    return <p className="px-6 text-center text-sm text-gray-300">The image file is missing on the server.</p>;
  }

  return (
    <>
      {state === 'loading' && (
        <span className="absolute h-8 w-8 animate-spin rounded-full border-4 border-white/20 border-t-white" />
      )}
      <img
        src={src}
        alt={`${photo.label} leaf photo, scan ${photo.id}`}
        onLoad={() => setState('ready')}
        onError={() => setState('failed')}
        className={`max-h-full max-w-full rounded-lg object-contain ${state === 'ready' ? '' : 'opacity-0'}`}
      />
    </>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-gray-400">{label}</dt>
      <dd className="mt-0.5 text-sm text-gray-800">{children}</dd>
    </div>
  );
}

function Lightbox({
  scopeRef,
  photo,
  index,
  loadedCount,
  total,
  hasMore,
  loadingMore,
  folder,
  onClose,
  onStep,
}: {
  scopeRef: RefObject<HTMLDivElement | null>;
  photo: FolderPhoto;
  index: number;
  loadedCount: number;
  total: number;
  hasMore: boolean;
  loadingMore: boolean;
  folder: string;
  onClose: () => void;
  onStep: (step: 1 | -1) => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  const atStart = index <= 0;
  const atEnd = index >= loadedCount - 1;
  const confidence = formatPercent(photo.confidence);
  const predicted = photo.predictedLabel ?? photo.predictedClass;

  const arrow =
    'absolute top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-xl text-white hover:bg-white/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-white/15';

  return (
    <div
      ref={scopeRef}
      role="group"
      aria-label={`Photo ${index + 1} of ${total}`}
      tabIndex={-1}
      className="absolute inset-0 z-10 flex flex-col bg-neutral-950 outline-none md:flex-row"
    >
      {/* ---------- The picture ---------- */}
      <div
        className="relative flex min-h-0 flex-1 items-center justify-center p-4"
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <span className="absolute left-3 top-3 rounded-full bg-black/60 px-3 py-1 text-xs text-white">
          {index + 1} of {total.toLocaleString('en-US')}
        </span>

        <button
          type="button"
          onClick={() => onStep(-1)}
          disabled={atStart}
          aria-label="Previous photo"
          className={`${arrow} left-3`}
        >
          ‹
        </button>

        <LightboxImage key={photo.id} photo={photo} />

        <button
          type="button"
          onClick={() => onStep(1)}
          disabled={atEnd}
          aria-label={atEnd && hasMore && loadingMore ? 'Loading the next photos' : 'Next photo'}
          className={`${arrow} right-3`}
        >
          {atEnd && hasMore && loadingMore ? (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
          ) : (
            '›'
          )}
        </button>
      </div>

      {/* ---------- The details ---------- */}
      <aside className="max-h-[45%] shrink-0 overflow-y-auto overscroll-contain bg-white p-5 md:max-h-none md:w-80">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-base font-semibold text-gray-900">{photo.label}</h3>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="shrink-0 rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-leaf-500"
          >
            ✕
          </button>
        </div>

        <div className="mt-2 flex flex-wrap gap-1.5">
          <ReviewBadge photo={photo} />
        </div>

        {!photo.fileAvailable && (
          <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            The image file is missing on the server, so this photo is skipped in the ZIP.
          </p>
        )}

        <dl className="mt-4 space-y-3">
          <Detail label="Model prediction">
            {predicted} · {confidence}
          </Detail>
          <Detail label="Review">
            {photo.reviewStatus === 'confirmed' && 'Confirmed by a CAO reviewer'}
            {photo.reviewStatus === 'corrected' &&
              `Corrected by a CAO reviewer from ${photo.correctedFrom ?? photo.predictedClass} to ${photo.label}`}
            {photo.reviewStatus === 'unreviewed' && 'Not reviewed yet'}
          </Detail>
          <Detail label="Date captured">{formatDateTime(photo.detectedAt)}</Detail>
          <Detail label="Barangay">{photo.barangay ?? '—'}</Detail>
          <Detail label="Farmer ID">#{photo.farmerId}</Detail>
          <Detail label="Scan ID">{photo.id}</Detail>
          <Detail label="Name in the ZIP">
            <span className="break-all font-mono text-xs">
              {folder}/{photo.fileName}
            </span>
          </Detail>
        </dl>

        <p className="mt-4 hidden text-xs text-gray-400 md:block">Use the ← → keys to move, Esc to go back.</p>
      </aside>
    </div>
  );
}

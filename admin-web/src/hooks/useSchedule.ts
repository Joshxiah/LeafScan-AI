/**
 * Loads the booked field visits between two days (inclusive) from
 * GET /api/agriculturists/schedule. Pass `null` for `from` / `to` to
 * skip loading. Bump `reloadKey` to fetch again (after a save, or a
 * 409 that proved the data was stale).
 */

import { useEffect, useState } from 'react';

import { ApiError } from '../services/api';
import { getSchedule } from '../services/agriculturist.service';
import type { ScheduleEntry } from '../types';

export function useSchedule(from: string | null, to: string | null, reloadKey = 0) {
  const [entries, setEntries] = useState<ScheduleEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const active = from !== null && to !== null;

  useEffect(() => {
    if (!from || !to) return;

    // `cancelled` drops the answer of a request a newer one has replaced.
    let cancelled = false;
    setIsLoading(true);
    setError(null);

    getSchedule(from, to)
      .then((result) => {
        if (!cancelled) setEntries(result);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setEntries([]);
        setError(err instanceof ApiError ? err.message : 'Could not load the schedule.');
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [from, to, reloadKey]);

  // Nothing requested (no dates): report nothing, whatever an earlier request left behind.
  return active ? { entries, isLoading, error } : { entries: [], isLoading: false, error: null };
}

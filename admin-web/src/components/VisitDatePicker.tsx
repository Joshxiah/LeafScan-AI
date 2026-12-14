/**
 * Calendar for choosing the day of an agriculturist's field visit.
 *
 * Days that cannot be chosen are greyed out:
 *   - days before today (Manila time), and
 *   - days the selected agriculturist is ALREADY booked on (crossed out,
 *     with the reason in the tooltip). One agriculturist, one visit per
 *     day. This report's own booking never blocks itself.
 *
 * The server enforces the same rule (409); this just makes the
 * impossible choice impossible to click.
 */

import { useMemo, useState } from 'react';

import { MonthCalendar } from './MonthCalendar';
import { useSchedule } from '../hooks/useSchedule';
import {
  formatDay,
  formatDayLong,
  gridRange,
  manilaToday,
  monthOf,
  type IsoDate,
  type YearMonth,
} from '../utils/dates';
import type { ScheduleEntry } from '../types';

interface VisitDatePickerProps {
  value: IsoDate | null;
  onChange: (date: IsoDate) => void;
  /** Whose bookings block days. null = nobody picked yet: only past days are blocked. */
  agriculturistId: number | null;
  agriculturistName?: string | null;
  /** This report's id - its own booking is not a clash. */
  reportId: number;
  /** Bump to reload the bookings (after a save or a 409). */
  reloadKey: number;
}

export function VisitDatePicker({
  value,
  onChange,
  agriculturistId,
  agriculturistName,
  reportId,
  reloadKey,
}: VisitDatePickerProps) {
  const today = manilaToday();
  const [month, setMonth] = useState<YearMonth>(() => monthOf(value ?? today));

  const range = useMemo(() => gridRange(month), [month]);
  const { entries, isLoading, error } = useSchedule(range.from, range.to, reloadKey);

  // The days this agriculturist is already busy, minus this report's own.
  const bookedByDate = useMemo(() => {
    const map = new Map<IsoDate, ScheduleEntry>();
    if (agriculturistId === null) return map;
    for (const entry of entries) {
      if (entry.agriculturistId === agriculturistId && entry.reportId !== reportId) {
        map.set(entry.assignedDate, entry);
      }
    }
    return map;
  }, [entries, agriculturistId, reportId]);

  return (
    <div className="rounded-lg border border-gray-200 p-3">
      <MonthCalendar
        month={month}
        onMonthChange={setMonth}
        headerExtra={
          isLoading ? (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-leaf-200 border-t-leaf-600" />
          ) : null
        }
        renderDay={(day) => {
          if (!day.inMonth) return <span className="block h-9" aria-hidden="true" />;

          const isPast = day.date < today;
          const booked = bookedByDate.get(day.date);
          const isSelected = day.date === value;
          const disabled = isPast || !!booked;

          const tone = isSelected
            ? 'bg-leaf-600 font-semibold text-white'
            : booked
              ? 'bg-red-50 text-red-300 line-through'
              : isPast
                ? 'text-gray-300'
                : 'text-gray-700 hover:bg-leaf-100';

          return (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(day.date)}
              aria-pressed={isSelected}
              aria-label={`${formatDayLong(day.date)}${booked ? ' - already booked' : isPast ? ' - past' : ''}`}
              title={
                booked
                  ? `${booked.agriculturistName} is already booked on this day (${booked.barangay ?? 'another report'})`
                  : isPast
                    ? 'This day has passed'
                    : undefined
              }
              className={`h-9 w-full rounded-lg text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-leaf-500 disabled:cursor-not-allowed ${tone} ${
                day.isToday && !isSelected ? 'ring-1 ring-leaf-500' : ''
              }`}
            >
              {day.day}
            </button>
          );
        }}
      />

      <p className="mt-2 text-xs text-gray-500">
        {value ? (
          <>
            Visit date: <span className="font-semibold text-gray-800">{formatDay(value)}</span>
          </>
        ) : (
          'Pick the day of the visit.'
        )}
      </p>
      <p className="mt-0.5 text-[11px] text-gray-400">
        Greyed-out days have passed
        {agriculturistId !== null
          ? `; crossed-out days are already booked for ${agriculturistName ?? 'this agriculturist'}.`
          : '. Choose an agriculturist to also see the days they are booked.'}
      </p>
      {error && <p className="mt-1 text-xs text-amber-700">{error} Booked days may not show.</p>}
    </div>
  );
}

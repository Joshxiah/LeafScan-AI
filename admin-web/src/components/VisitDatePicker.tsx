/**
 * Date field + calendar for choosing the day of an agriculturist's field visit.
 *
 * The calendar is open while no day is chosen (it "pops up" as soon as the
 * agriculturist is picked). Picking a day folds it into a one-line field
 * showing that day; click the field to reopen it and change the day.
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
  // Reopened by hand after a day was picked; with no day chosen it is always open.
  const [open, setOpen] = useState(false);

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

  // A day picked earlier that THIS agriculturist is already booked on (they
  // were just switched): keep the calendar open so another day gets picked.
  const valueIsBooked = value !== null && bookedByDate.has(value);
  const showCalendar = open || value === null || valueIsBooked;

  return (
    <div>
      {value !== null && (
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          disabled={valueIsBooked}
          aria-expanded={showCalendar}
          className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-leaf-500 ${
            valueIsBooked
              ? 'border-red-300 bg-red-50 text-red-700'
              : 'border-gray-200 bg-white text-gray-800 hover:border-leaf-400'
          }`}
        >
          <span className="font-medium">{formatDay(value)}</span>
          <span className={`text-xs font-medium ${valueIsBooked ? 'text-red-600' : 'text-leaf-700'}`}>
            {valueIsBooked ? 'Booked - pick another day' : showCalendar ? 'Close' : 'Change'}
          </span>
        </button>
      )}

      {showCalendar && (
        <div className={`rounded-lg border border-gray-200 p-3 ${value !== null ? 'mt-2' : ''}`}>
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
                  onClick={() => {
                    onChange(day.date);
                    setOpen(false);
                  }}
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
            {value ? 'Pick another day to change it.' : 'Pick the day of the visit.'}
          </p>
          <p className="mt-0.5 text-[11px] text-gray-400">
            Greyed-out days have passed
            {agriculturistId !== null
              ? `; crossed-out days are already booked for ${agriculturistName ?? 'this agriculturist'}.`
              : '. Choose an agriculturist to also see the days they are booked.'}
          </p>
          {error && <p className="mt-1 text-xs text-amber-700">{error} Booked days may not show.</p>}
        </div>
      )}
    </div>
  );
}

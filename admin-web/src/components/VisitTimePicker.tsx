/**
 * Start time of an agriculturist's field visit. Required (the day alone is
 * not enough to book anyone).
 *
 * The times are wall-clock Manila times ('HH:MM', 24-hour) in 30-minute
 * steps; whatever the server holds is always shown, even if it is not one of
 * the steps. One agriculturist can do several visits in a day, but a visit
 * holds them for about 3 hours (utils/visitSlots.ts), so a time that would
 * overlap one of their OTHER visits that day is disabled, with the visit in
 * the way named in the option.
 *
 * On TODAY (Manila) the times that have already gone by are not offered at
 * all: at 2:30 PM the list starts at 2:30 PM. (A time the report already
 * holds, `keepTime`, stays listed so re-saving it still works.)
 */

import { useMemo } from 'react';

import { formatTime, VISIT_TIMES, type IsoDate } from '../utils/dates';
import { findClash, isVisitTimePast, VISIT_MINUTES, visitSpanText } from '../utils/visitSlots';
import type { ScheduleEntry } from '../types';

interface VisitTimePickerProps {
  value: string | null;
  onChange: (time: string) => void;
  /** The agriculturist's OTHER visits on the chosen day (this report's own is not a clash). */
  busy: readonly ScheduleEntry[];
  /** The day of the visit: on today, times that have passed are left out. */
  date: IsoDate;
  /** The current moment (refreshed by the caller while the form is open). */
  now: Date;
  /** The time this report already holds on this day (unchanged, so it is not "new"); stays listed. */
  keepTime?: string | null;
}

export function VisitTimePicker({ value, onChange, busy, date, now, keepTime = null }: VisitTimePickerProps) {
  const options = useMemo(
    () => (value && !VISIT_TIMES.includes(value) ? [...VISIT_TIMES, value].sort() : VISIT_TIMES),
    [value]
  );

  // Times that have gone by today are hidden - except the one picked / saved.
  const shown = options.filter(
    (time) => !isVisitTimePast(date, time, now) || time === value || time === keepTime
  );
  const hasFreeTime = options.some(
    (time) => !isVisitTimePast(date, time, now) && findClash(time, busy) === undefined
  );

  return (
    <div>
      <select
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Time of the visit"
        className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-leaf-500 focus:outline-none"
      >
        <option value="" disabled>
          — Select a time —
        </option>
        {shown.map((time) => {
          const clash = findClash(time, busy);
          const gone = isVisitTimePast(date, time, now) && time !== keepTime;
          return (
            <option key={time} value={time} disabled={clash !== undefined || gone}>
              {formatTime(time)}
              {gone
                ? ' — already passed'
                : clash
                ? clash.assignedTime
                  ? ` — busy: ${clash.farmerName}, ${visitSpanText(clash.assignedTime)}`
                  : ` — busy: ${clash.farmerName} (visit with no set time holds the day)`
                : ''}
            </option>
          );
        })}
      </select>

      {!hasFreeTime && (
        <p className="mt-1 text-xs text-red-600">
          No time left on this day. Pick another day or agriculturist.
        </p>
      )}
      {busy.length > 0 && (
        <p className="mt-1 text-xs text-gray-500">
          Already booked that day:{' '}
          {busy
            .map((visit) =>
              visit.assignedTime
                ? `${visitSpanText(visit.assignedTime)} (${visit.farmerName})`
                : `no set time (${visit.farmerName})`
            )
            .join('; ')}
          .
        </p>
      )}
      <p className="mt-0.5 text-[11px] text-gray-400">
        A visit takes about {VISIT_MINUTES / 60} hours, so visits of one agriculturist cannot overlap. A visit
        that is already Field Assessment Completed frees the time.
      </p>
    </div>
  );
}

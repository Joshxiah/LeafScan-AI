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
 */

import { useMemo } from 'react';

import { formatTime, VISIT_TIMES } from '../utils/dates';
import { findClash, VISIT_MINUTES, visitSpanText } from '../utils/visitSlots';
import type { ScheduleEntry } from '../types';

interface VisitTimePickerProps {
  value: string | null;
  onChange: (time: string) => void;
  /** The agriculturist's OTHER visits on the chosen day (this report's own is not a clash). */
  busy: readonly ScheduleEntry[];
}

export function VisitTimePicker({ value, onChange, busy }: VisitTimePickerProps) {
  const options = useMemo(
    () => (value && !VISIT_TIMES.includes(value) ? [...VISIT_TIMES, value].sort() : VISIT_TIMES),
    [value]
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
        {options.map((time) => {
          const clash = findClash(time, busy);
          return (
            <option key={time} value={time} disabled={clash !== undefined}>
              {formatTime(time)}
              {clash
                ? clash.assignedTime
                  ? ` — busy: ${clash.farmerName}, ${visitSpanText(clash.assignedTime)}`
                  : ` — busy: ${clash.farmerName} (visit with no set time holds the day)`
                : ''}
            </option>
          );
        })}
      </select>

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
        A visit takes about {VISIT_MINUTES / 60} hours, so visits of one agriculturist cannot overlap.
      </p>
    </div>
  );
}

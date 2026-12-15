/**
 * Time of day for an agriculturist's field visit.
 *
 * Optional: "No set time" leaves the visit open for the day. The times are
 * wall-clock Manila times ('HH:MM', 24-hour) in 30-minute steps; whatever the
 * server holds is always shown, even if it is not one of the steps.
 * One agriculturist still has only ONE visit per day - the time says when
 * during that day, it is not a second booking slot.
 */

import { useMemo } from 'react';

import { formatTime, VISIT_TIMES } from '../utils/dates';

interface VisitTimePickerProps {
  value: string | null;
  onChange: (time: string | null) => void;
}

export function VisitTimePicker({ value, onChange }: VisitTimePickerProps) {
  const options = useMemo(
    () => (value && !VISIT_TIMES.includes(value) ? [...VISIT_TIMES, value].sort() : VISIT_TIMES),
    [value]
  );

  return (
    <select
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || null)}
      aria-label="Time of the visit"
      className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-leaf-500 focus:outline-none"
    >
      <option value="">— No set time —</option>
      {options.map((time) => (
        <option key={time} value={time}>
          {formatTime(time)}
        </option>
      ))}
    </select>
  );
}

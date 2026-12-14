/**
 * A month grid with a title and previous / next / Today controls.
 *
 * It only draws the frame: the page decides what goes in each day cell
 * (a small clickable number in the date picker, name chips in the
 * schedule), through `renderDay`. Weeks start on Sunday and only whole
 * weeks are drawn.
 */

import { useMemo, type ReactNode } from 'react';

import {
  WEEKDAYS,
  addMonths,
  buildMonthGrid,
  manilaToday,
  monthOf,
  monthTitle,
  type CalendarDay,
  type YearMonth,
} from '../utils/dates';

interface MonthCalendarProps {
  month: YearMonth;
  onMonthChange: (month: YearMonth) => void;
  /** The cell for one day. Must return one element per day (use a placeholder for blanks). */
  renderDay: (day: CalendarDay & { isToday: boolean }) => ReactNode;
  /** Gap and weekday-label size. 'roomy' is for the full-width schedule. */
  size?: 'compact' | 'roomy';
  /** Shown at the far right of the header, e.g. a loading spinner. */
  headerExtra?: ReactNode;
}

export function MonthCalendar({
  month,
  onMonthChange,
  renderDay,
  size = 'compact',
  headerExtra,
}: MonthCalendarProps) {
  const grid = useMemo(() => buildMonthGrid(month), [month]);
  const today = manilaToday();
  const todayMonth = monthOf(today);
  const isThisMonth = todayMonth.year === month.year && todayMonth.month === month.month;

  const navButton =
    'rounded-lg border border-gray-200 px-2.5 py-1 text-sm text-gray-600 hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-leaf-500';

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onMonthChange(addMonths(month, -1))}
            className={navButton}
            aria-label="Previous month"
          >
            ‹
          </button>
          <button
            type="button"
            onClick={() => onMonthChange(addMonths(month, 1))}
            className={navButton}
            aria-label="Next month"
          >
            ›
          </button>
          <h3 className="ml-1 text-sm font-semibold text-gray-900" aria-live="polite">
            {monthTitle(month)}
          </h3>
        </div>

        <div className="flex items-center gap-2">
          {headerExtra}
          <button
            type="button"
            onClick={() => onMonthChange(todayMonth)}
            disabled={isThisMonth}
            className={`${navButton} text-xs disabled:cursor-default disabled:opacity-40`}
          >
            Today
          </button>
        </div>
      </div>

      <div className={`grid grid-cols-7 ${size === 'roomy' ? 'gap-px bg-gray-200' : 'gap-1'}`}>
        {WEEKDAYS.map((weekday) => (
          <div
            key={weekday}
            className={`text-center text-[11px] font-medium uppercase tracking-wide text-gray-400 ${
              size === 'roomy' ? 'bg-gray-50 py-2' : 'pb-1'
            }`}
          >
            {weekday}
          </div>
        ))}
        {grid.map((day) => (
          <div key={day.date} className={size === 'roomy' ? 'bg-white' : undefined}>
            {renderDay({ ...day, isToday: day.date === today })}
          </div>
        ))}
      </div>
    </div>
  );
}

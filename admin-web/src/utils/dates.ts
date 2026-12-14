/**
 * Calendar-day helpers for the assignment calendar.
 *
 * A visit date is a plain calendar day written 'YYYY-MM-DD' (what the
 * API sends and stores). It is never run through `new Date('2026-12-15')`
 * and local time - that parses as UTC midnight and reads back as the
 * previous day in some zones. All day maths here is done in UTC on
 * purpose, so the same string is always the same day. The only thing
 * that needs a real zone is "what day is it now?", answered in
 * Asia/Manila, the City Agriculture Office's zone.
 */

export type IsoDate = string;

/** A month on the calendar; `month` is 1-12. */
export interface YearMonth {
  year: number;
  month: number;
}

export interface CalendarDay {
  date: IsoDate;
  /** Day of the month, 1-31. */
  day: number;
  /** false for the grey days of the previous / next month that fill the grid. */
  inMonth: boolean;
}

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const MANILA_TZ = 'Asia/Manila';

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export function toIso(year: number, month: number, day: number): IsoDate {
  return `${year}-${pad(month)}-${pad(day)}`;
}

function fromUtcDate(date: Date): IsoDate {
  return toIso(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
}

/** Today in Manila, whatever zone the browser is in. */
export function manilaToday(now: Date = new Date()): IsoDate {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: MANILA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function monthOf(iso: IsoDate): YearMonth {
  const [year, month] = iso.split('-').map(Number);
  return { year, month };
}

export function addMonths({ year, month }: YearMonth, delta: number): YearMonth {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export function monthTitle({ year, month }: YearMonth): string {
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** 'Tue, Dec 15, 2026'. */
export function formatDay(iso: IsoDate): string {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** 'Tuesday, December 15, 2026'. */
export function formatDayLong(iso: IsoDate): string {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * The weeks to draw for a month, Sunday first: whole weeks only, so the
 * first row starts on a Sunday and the last ends on a Saturday (4-6 rows).
 */
export function buildMonthGrid({ year, month }: YearMonth): CalendarDay[] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const leading = first.getUTCDay();
  const rows = Math.ceil((leading + lastDay) / 7);

  const days: CalendarDay[] = [];
  for (let i = 0; i < rows * 7; i++) {
    const date = new Date(Date.UTC(year, month - 1, 1 - leading + i));
    days.push({
      date: fromUtcDate(date),
      day: date.getUTCDate(),
      inMonth: date.getUTCMonth() === month - 1,
    });
  }
  return days;
}

/** First and last day on the grid for a month - the range to ask the API for. */
export function gridRange(month: YearMonth): { from: IsoDate; to: IsoDate } {
  const grid = buildMonthGrid(month);
  return { from: grid[0].date, to: grid[grid.length - 1].date };
}

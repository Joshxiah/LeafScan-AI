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

/**
 * The Manila wall-clock time right now as minutes since midnight (2:30 PM is
 * 870), whatever zone the browser is in. Whole minutes: 2:30:59 PM is 870.
 */
export function manilaNowMinutes(now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: MANILA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const hours = Number(parts.find((part) => part.type === 'hour')?.value ?? '0');
  const minutes = Number(parts.find((part) => part.type === 'minute')?.value ?? '0');
  return hours * 60 + minutes;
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

/** '08:30' / '17:00' -> '8:30 AM' / '5:00 PM'. Wall-clock text only: no Date, no zone. */
export function formatTime(hhmm: string): string {
  const match = /^(\d{2}):(\d{2})/.exec(hhmm);
  if (!match) return hhmm;
  const hours = Number(match[1]);
  const minutes = match[2];
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hours12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hours12}:${minutes} ${suffix}`;
}

/** Times offered for a field visit: every 30 minutes from 6:00 AM to 6:00 PM, as 'HH:MM'. */
export const VISIT_TIMES: readonly string[] = Array.from({ length: 25 }, (_, i) => {
  const total = 6 * 60 + i * 30;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
});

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

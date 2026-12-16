/**
 * Calendar-day helpers for the assignment calendar.
 *
 * An assignment date is a plain calendar day, written 'YYYY-MM-DD'
 * and stored in a MySQL DATE column. It has no time and no time zone,
 * so it is NEVER turned into a JS Date and back through local time
 * (that is how "Dec 15" silently becomes "Dec 14" on a server in
 * another zone). The only moment a zone matters is "what day is it
 * right now?", and the answer is always the City Agriculture Office's:
 * Asia/Manila (UTC+8, no daylight saving).
 */

export const MANILA_TZ = 'Asia/Manila';

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar day written 'YYYY-MM-DD' ('2026-02-30' is not one). */
export function isValidIsoDate(value: string): boolean {
  const match = ISO_DAY.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= daysInMonth;
}

const CLOCK_TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * True for a wall-clock time written 'HH:MM' on the 24-hour clock
 * ('08:30', '17:00'). It is the visit time in Manila as the admin read it
 * off the clock - stored as-is in a TIME column, never converted.
 */
export function isValidClockTime(value: string): boolean {
  return CLOCK_TIME.test(value);
}

/** Today's date in Manila as 'YYYY-MM-DD', whatever zone the server runs in. */
export function manilaToday(now: Date = new Date()): string {
  // The en-CA locale prints dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: MANILA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * The Manila wall-clock time right now, as minutes since midnight (14:30 ->
 * 870), whatever zone the server runs in. Whole minutes: 14:30:59 is 870.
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

/** '2026-12-15' -> 'Tuesday, December 15, 2026'. Pure calendar maths, no local time. */
export function formatLongDate(isoDate: string): string {
  const match = ISO_DAY.exec(isoDate);
  if (!match) return isoDate;
  const when = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return when.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

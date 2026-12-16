/**
 * When do two field visits of the SAME agriculturist clash?
 *
 * One agriculturist may do several visits on one day, as long as they do not
 * overlap: Celda can see Susan's farm at 8:00 AM and Celda Flores' farm at
 * 11:00 AM. A visit is stored with its START time only ('HH:MM', Manila
 * wall clock), and is assumed to hold the agriculturist for VISIT_MINUTES -
 * so two visits clash when their start times are less than that far apart.
 *
 * A booking that has a day but NO time (made before the time became required)
 * cannot be shown not to overlap anything, so it holds the whole day until
 * somebody gives it a time.
 *
 * admin-web/src/utils/visitSlots.ts holds the same rule, to grey out the
 * impossible choices in the form. This file is the authority: the server
 * answers 409 AGRICULTURIST_BOOKED whatever the browser allowed. Keep
 * VISIT_MINUTES equal in both.
 */

import { manilaNowMinutes, manilaToday } from './manilaDate';

/** How long one visit holds the agriculturist, in minutes (3 hours). */
export const VISIT_MINUTES = 180;

/** 'HH:MM' -> minutes since midnight. */
export function clockToMinutes(hhmm: string): number {
  const [hours, minutes] = hhmm.split(':').map(Number);
  return hours * 60 + minutes;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Minutes since midnight -> 'HH:MM' (wraps past midnight). */
export function minutesToClock(total: number): string {
  const wrapped = ((total % 1440) + 1440) % 1440;
  return `${pad(Math.floor(wrapped / 60))}:${pad(wrapped % 60)}`;
}

/** '08:30' / '17:00' -> '8:30 AM' / '5:00 PM'. Wall-clock text only: no Date, no zone. */
export function formatClock(hhmm: string): string {
  const match = /^(\d{2}):(\d{2})/.exec(hhmm);
  if (!match) return hhmm;
  const hours = Number(match[1]);
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hours12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hours12}:${match[2]} ${suffix}`;
}

/** When a visit that starts at `start` is over: '08:00' -> '11:00'. */
export function visitEnd(start: string): string {
  return minutesToClock(clockToMinutes(start) + VISIT_MINUTES);
}

/** '8:00 AM to 11:00 AM' for a visit starting at `start`. */
export function formatVisitSpan(start: string): string {
  return `${formatClock(start)} to ${formatClock(visitEnd(start))}`;
}

/**
 * Has a visit that starts at `time` on `isoDate` already begun? Only TODAY
 * (Manila) can have a start time that has passed: a visit at 2:30 PM is
 * still bookable at 2:30 PM, but at 2:31 PM it is not. Earlier DAYS are the
 * date check's business, later days never have passed.
 */
export function isVisitTimePast(isoDate: string, time: string, now: Date = new Date()): boolean {
  if (isoDate !== manilaToday(now)) return false;
  return clockToMinutes(time) < manilaNowMinutes(now);
}

/**
 * Do two visits of one agriculturist on one day overlap? `null` is a visit
 * with no set time, which holds the whole day.
 */
export function visitsOverlap(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return true;
  return Math.abs(clockToMinutes(a) - clockToMinutes(b)) < VISIT_MINUTES;
}

/** The first of `others` (same agriculturist, same day) that a visit at `time` would overlap. */
export function findClash<T extends { assignedTime: string | null }>(
  time: string | null,
  others: readonly T[]
): T | undefined {
  return others.find((other) => visitsOverlap(time, other.assignedTime));
}

/**
 * When do two field visits of the SAME agriculturist clash?
 *
 * One agriculturist may do several visits on one day as long as they do not
 * overlap (Susan's farm at 8:00 AM, Celda Flores' at 11:00 AM). A visit is
 * stored with its START time and holds the agriculturist for VISIT_MINUTES, so
 * two visits clash when their start times are less than that far apart. A
 * visit with a day but NO time (made before the time was required) holds the
 * whole day.
 *
 * This only greys out the impossible choices in the form. The server holds
 * the same rule (backend/src/utils/visitSlots.ts) and answers 409 whatever
 * the browser allowed - keep VISIT_MINUTES equal in both.
 */

import { formatTime, VISIT_TIMES } from './dates';

/** How long one visit holds the agriculturist, in minutes (3 hours). */
export const VISIT_MINUTES = 180;

/** The slice of a booked visit these helpers need (a ScheduleEntry fits). */
export interface TimedVisit {
  assignedTime: string | null;
}

function toMinutes(hhmm: string): number {
  const [hours, minutes] = hhmm.split(':').map(Number);
  return hours * 60 + minutes;
}

/** When a visit that starts at `start` is over: '08:00' -> '11:00'. */
export function visitEnd(start: string): string {
  const total = (toMinutes(start) + VISIT_MINUTES) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** '8:00 AM – 11:00 AM' for a visit starting at `start`. */
export function visitSpanText(start: string): string {
  return `${formatTime(start)} – ${formatTime(visitEnd(start))}`;
}

/** Do two visits of one agriculturist on one day overlap? `null` holds the whole day. */
export function visitsOverlap(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return true;
  return Math.abs(toMinutes(a) - toMinutes(b)) < VISIT_MINUTES;
}

/** The first of `others` (same agriculturist, same day) that a visit at `time` would overlap. */
export function findClash<T extends TimedVisit>(time: string | null, others: readonly T[]): T | undefined {
  return others.find((other) => visitsOverlap(time, other.assignedTime));
}

/** Can no visit at all still be added to this day? (Nothing in the day's time list is free.) */
export function isDayFull(visits: readonly TimedVisit[]): boolean {
  if (visits.length === 0) return false;
  return VISIT_TIMES.every((time) => findClash(time, visits) !== undefined);
}

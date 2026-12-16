/**
 * When does a report keep its agriculturist assignment?
 *
 * The lifecycle is
 *   pending -> under_review -> verified -> agriculturist_required
 *   -> agriculturist_assigned -> field_assessment_completed -> resolved
 *
 * An assignment (agriculturist + visit day + optional time) only exists
 * from `agriculturist_assigned` on. Moving a report BACK to a step before
 * that undoes it: the agriculturist, day and time are cleared, which also
 * frees that day on the agriculturist's calendar. The later steps keep the
 * assignment as the record of who went.
 */

const STATUSES_BEFORE_ASSIGNMENT: ReadonlySet<string> = new Set([
  'pending',
  'under_review',
  'verified',
  'agriculturist_required',
]);

/** True when moving a report to `status` must clear its agriculturist assignment. */
export function clearsAssignment(status: string): boolean {
  return STATUSES_BEFORE_ASSIGNMENT.has(status);
}

/**
 * Statuses in which the visit is DONE. The agriculturist has been (or the
 * CAO has checked the case off), so the visit no longer holds them: their
 * time is free for another report even when the 3 hours of the visit have
 * not run out yet. The assignment itself stays on the report as the record
 * of who went, and the visit stays on the calendar.
 */
export const FINISHED_VISIT_STATUSES: readonly string[] = ['field_assessment_completed', 'resolved'];

/** True when a report with this status no longer holds its agriculturist's time. */
export function isVisitFinished(status: string): boolean {
  return FINISHED_VISIT_STATUSES.includes(status);
}

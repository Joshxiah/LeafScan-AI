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

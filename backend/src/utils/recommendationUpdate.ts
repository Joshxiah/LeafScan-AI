/**
 * Which columns a PATCH /api/recommendations/:id writes.
 *
 * One recommendation is ONE row holding both languages: the English
 * columns (title, recommendation_text, application_method,
 * preventive_measures) and their Cebuano twins (*_ceb). The two
 * languages are saved independently:
 *
 *   - a field the request does not mention is never touched;
 *   - sending English never changes a *_ceb column, and sending
 *     Cebuano never changes an English one (an English edit used to
 *     NULL the matching Cebuano text - that is gone);
 *   - an empty Cebuano value is stored as NULL, which makes the mobile
 *     app fall back to the English text for that field.
 *
 * Kept as a pure function (no database) so the rule is unit-tested.
 * Column names come from the fixed lists below, never from user input,
 * so building the SET clause from them is safe.
 */

import type { UpdateRecommendationInput } from './validation';

export interface ColumnAssignment {
  column: string;
  value: string | number | null;
}

/** Optional text fields: '' means "no text" and is stored as NULL. */
const OPTIONAL_TEXT: ReadonlyArray<[keyof UpdateRecommendationInput, string]> = [
  ['applicationMethod', 'application_method'],
  ['preventiveMeasures', 'preventive_measures'],
  ['titleCeb', 'title_ceb'],
  ['recommendationTextCeb', 'recommendation_text_ceb'],
  ['applicationMethodCeb', 'application_method_ceb'],
  ['preventiveMeasuresCeb', 'preventive_measures_ceb'],
];

/** English fields that are required in the table, so never NULL. */
const REQUIRED_TEXT: ReadonlyArray<[keyof UpdateRecommendationInput, string]> = [
  ['title', 'title'],
  ['recommendationText', 'recommendation_text'],
];

export function buildRecommendationAssignments(
  input: UpdateRecommendationInput
): ColumnAssignment[] {
  const assignments: ColumnAssignment[] = [];

  for (const [key, column] of REQUIRED_TEXT) {
    const value = input[key];
    if (typeof value === 'string') assignments.push({ column, value });
  }

  for (const [key, column] of OPTIONAL_TEXT) {
    const value = input[key];
    if (value === undefined) continue;
    assignments.push({ column, value: typeof value === 'string' && value !== '' ? value : null });
  }

  if (input.controlLevel !== undefined) {
    assignments.push({ column: 'control_level', value: input.controlLevel });
  }
  if (input.isActive !== undefined) {
    assignments.push({ column: 'is_active', value: input.isActive ? 1 : 0 });
  }

  return assignments;
}

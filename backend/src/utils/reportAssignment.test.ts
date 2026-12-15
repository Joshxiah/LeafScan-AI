import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { clearsAssignment } from './reportAssignment';
import { reportStatusSchema } from './validation';

describe('clearsAssignment (moving a report back before assignment)', () => {
  it('clears the assignment for every step before Agriculturist Assigned', () => {
    for (const status of ['pending', 'under_review', 'verified', 'agriculturist_required']) {
      assert.equal(clearsAssignment(status), true, status);
    }
  });

  it('keeps the assignment from Agriculturist Assigned onward', () => {
    for (const status of ['agriculturist_assigned', 'field_assessment_completed', 'resolved']) {
      assert.equal(clearsAssignment(status), false, status);
    }
  });
});

describe('reportStatusSchema without an assignment', () => {
  it('needs no agriculturist, date or time for any status but Agriculturist Assigned', () => {
    for (const status of [
      'under_review',
      'verified',
      'agriculturist_required',
      'field_assessment_completed',
      'resolved',
    ]) {
      const parsed = reportStatusSchema.parse({ status });
      assert.equal(parsed.agriculturistId, undefined, status);
      assert.equal(parsed.assignedDate, undefined, status);
      assert.equal(parsed.assignedTime, undefined, status);
    }
  });

  it('still accepts Agriculturist Assigned with an agriculturist, a date and a time', () => {
    const parsed = reportStatusSchema.parse({
      status: 'agriculturist_assigned',
      agriculturistId: 3,
      assignedDate: '2026-12-16',
      assignedTime: '09:00',
    });
    assert.equal(parsed.agriculturistId, 3);
    assert.equal(parsed.assignedDate, '2026-12-16');
    assert.equal(parsed.assignedTime, '09:00');
  });
});

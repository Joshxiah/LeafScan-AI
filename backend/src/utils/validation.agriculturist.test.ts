import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  createAgriculturistSchema,
  reportStatusSchema,
  scheduleQuerySchema,
  updateAgriculturistSchema,
} from './validation';

describe('agriculturist service area (barangays)', () => {
  it('accepts several barangays from the fixed list on create', () => {
    const parsed = createAgriculturistSchema.parse({
      fullName: 'Joselito Ubaub',
      barangays: ['Danlugan', 'Dao', 'Datagan'],
    });
    assert.deepEqual(parsed.barangays, ['Danlugan', 'Dao', 'Datagan']);
  });

  it('treats barangays as optional on create', () => {
    const parsed = createAgriculturistSchema.parse({ fullName: 'Joselito Ubaub' });
    assert.equal(parsed.barangays, undefined);
  });

  it('accepts an empty list on update (clears the service area)', () => {
    const parsed = updateAgriculturistSchema.parse({ barangays: [] });
    assert.deepEqual(parsed.barangays, []);
  });

  it('leaves barangays undefined on update when it is not sent', () => {
    const parsed = updateAgriculturistSchema.parse({ fullName: 'Joselito Ubaub' });
    assert.equal(parsed.barangays, undefined);
  });

  it('rejects a barangay that is not in the fixed list', () => {
    assert.throws(() =>
      updateAgriculturistSchema.parse({ barangays: ['Danlugan', 'Not A Barangay'] })
    );
  });

  it('rejects a single string where a list is expected', () => {
    assert.throws(() => updateAgriculturistSchema.parse({ barangays: 'Danlugan' }));
  });
});

describe('assignment date (reportStatusSchema.assignedDate)', () => {
  const status = 'agriculturist_assigned';

  it('accepts a real YYYY-MM-DD day alongside the agriculturist', () => {
    const parsed = reportStatusSchema.parse({ status, agriculturistId: 3, assignedDate: '2026-12-15' });
    assert.equal(parsed.assignedDate, '2026-12-15');
  });

  it('leaves it undefined when not sent, and allows null to clear it', () => {
    assert.equal(reportStatusSchema.parse({ status }).assignedDate, undefined);
    assert.equal(reportStatusSchema.parse({ status, assignedDate: null }).assignedDate, null);
  });

  it('rejects impossible or badly formatted dates', () => {
    for (const assignedDate of ['2026-02-30', '15/12/2026', '2026-12-15T10:00:00Z', 'tomorrow', '']) {
      assert.throws(() => reportStatusSchema.parse({ status, agriculturistId: 3, assignedDate }), assignedDate);
    }
  });
});

describe('assignment time (reportStatusSchema.assignedTime)', () => {
  const status = 'agriculturist_assigned';

  it('accepts HH:MM next to the date', () => {
    const parsed = reportStatusSchema.parse({
      status,
      agriculturistId: 3,
      assignedDate: '2026-12-15',
      assignedTime: '08:30',
    });
    assert.equal(parsed.assignedTime, '08:30');
  });

  it('leaves it undefined when not sent, and allows null to clear it', () => {
    assert.equal(reportStatusSchema.parse({ status }).assignedTime, undefined);
    assert.equal(reportStatusSchema.parse({ status, assignedTime: null }).assignedTime, null);
  });

  it('rejects impossible or badly formatted times', () => {
    for (const assignedTime of ['24:00', '08:61', '8:30', '08:30:00', '8:30 AM', 'noon', '']) {
      assert.throws(() => reportStatusSchema.parse({ status, agriculturistId: 3, assignedTime }), assignedTime);
    }
  });
});

describe('schedule query (GET /agriculturists/schedule)', () => {
  it('accepts a month range', () => {
    assert.deepEqual(scheduleQuerySchema.parse({ from: '2026-12-01', to: '2026-12-31' }), {
      from: '2026-12-01',
      to: '2026-12-31',
    });
  });

  it('rejects a reversed range, a bad date, or a huge span', () => {
    assert.throws(() => scheduleQuerySchema.parse({ from: '2026-12-31', to: '2026-12-01' }));
    assert.throws(() => scheduleQuerySchema.parse({ from: '2026-12-01', to: 'later' }));
    assert.throws(() => scheduleQuerySchema.parse({ from: '2020-01-01', to: '2026-12-31' }));
    assert.throws(() => scheduleQuerySchema.parse({ from: '2026-12-01' }));
  });
});

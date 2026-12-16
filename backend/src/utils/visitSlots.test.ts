import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  clockToMinutes,
  findClash,
  formatClock,
  formatVisitSpan,
  isVisitTimePast,
  minutesToClock,
  visitEnd,
  visitsOverlap,
  VISIT_MINUTES,
} from './visitSlots';

describe('visitsOverlap (one agriculturist, one day)', () => {
  it('a visit holds the agriculturist for 3 hours', () => {
    assert.equal(VISIT_MINUTES, 180);
  });

  it('allows 8:00 AM for one farmer and 11:00 AM for another (the CAO example)', () => {
    assert.equal(visitsOverlap('08:00', '11:00'), false);
    assert.equal(visitsOverlap('11:00', '08:00'), false);
  });

  it('refuses a visit that starts before the earlier one is over', () => {
    assert.equal(visitsOverlap('08:00', '10:30'), true);
    assert.equal(visitsOverlap('08:00', '08:30'), true);
    assert.equal(visitsOverlap('10:59', '08:00'), true);
  });

  it('refuses the very same time', () => {
    assert.equal(visitsOverlap('08:00', '08:00'), true);
  });

  it('also refuses starting shortly BEFORE an existing visit', () => {
    assert.equal(visitsOverlap('05:30', '08:00'), true);
    assert.equal(visitsOverlap('05:00', '08:00'), false);
  });

  it('a visit with no set time holds the whole day', () => {
    assert.equal(visitsOverlap(null, '08:00'), true);
    assert.equal(visitsOverlap('17:00', null), true);
    assert.equal(visitsOverlap(null, null), true);
  });
});

describe('findClash', () => {
  const susan = { assignedTime: '08:00', farmer: 'Susan Bangcoyan' };

  it('finds nothing when the new visit starts after the existing one is over', () => {
    assert.equal(findClash('11:00', [susan]), undefined);
    assert.equal(findClash('14:30', [susan]), undefined);
  });

  it('names the visit in the way', () => {
    assert.equal(findClash('10:00', [susan])?.farmer, 'Susan Bangcoyan');
  });

  it('checks every visit of the day, not just the first', () => {
    const day = [susan, { assignedTime: '14:00', farmer: 'Celda Flores' }];
    assert.equal(findClash('12:00', day)?.farmer, 'Celda Flores');
    // 11:00 is exactly 3 hours after the first and 3 hours before the second: it fits.
    assert.equal(findClash('11:00', day), undefined);
    assert.equal(findClash('17:00', day), undefined);
  });

  it('a day with no other visits is always free', () => {
    assert.equal(findClash('08:00', []), undefined);
  });

  it('a no-time visit blocks every time that day', () => {
    assert.ok(findClash('06:00', [{ assignedTime: null }]));
    assert.ok(findClash('18:00', [{ assignedTime: null }]));
  });
});

describe('clock text', () => {
  it('converts between HH:MM and minutes', () => {
    assert.equal(clockToMinutes('08:30'), 510);
    assert.equal(minutesToClock(510), '08:30');
    assert.equal(minutesToClock(1500), '01:00');
  });

  it('writes 12-hour times', () => {
    assert.equal(formatClock('08:00'), '8:00 AM');
    assert.equal(formatClock('12:00'), '12:00 PM');
    assert.equal(formatClock('00:30'), '12:30 AM');
    assert.equal(formatClock('17:45'), '5:45 PM');
  });

  it('says when a visit is over', () => {
    assert.equal(visitEnd('08:00'), '11:00');
    assert.equal(formatVisitSpan('08:00'), '8:00 AM to 11:00 AM');
    assert.equal(formatVisitSpan('10:30'), '10:30 AM to 1:30 PM');
  });
});

describe('isVisitTimePast (a start time that already went by today)', () => {
  // 2026-12-16 14:30 in Manila (06:30 UTC)
  const now = new Date('2026-12-16T06:30:00Z');

  it('6:00 AM to 2:29 PM are gone today, 2:30 PM itself is still fine', () => {
    assert.equal(isVisitTimePast('2026-12-16', '06:00', now), true);
    assert.equal(isVisitTimePast('2026-12-16', '12:00', now), true);
    assert.equal(isVisitTimePast('2026-12-16', '14:29', now), true);
    assert.equal(isVisitTimePast('2026-12-16', '14:30', now), false);
    assert.equal(isVisitTimePast('2026-12-16', '15:00', now), false);
    assert.equal(isVisitTimePast('2026-12-16', '18:00', now), false);
  });

  it('a minute later 2:30 PM is gone too', () => {
    assert.equal(isVisitTimePast('2026-12-16', '14:30', new Date('2026-12-16T06:31:00Z')), true);
  });

  it('only today can be past: tomorrow at 6:00 AM is fine', () => {
    assert.equal(isVisitTimePast('2026-12-17', '06:00', now), false);
  });

  it('uses the Manila day, not the server day', () => {
    // 20:00 UTC on the 16th is already 04:00 on the 17th in Manila
    const lateUtc = new Date('2026-12-16T20:00:00Z');
    assert.equal(isVisitTimePast('2026-12-17', '03:00', lateUtc), true);
    assert.equal(isVisitTimePast('2026-12-17', '06:00', lateUtc), false);
    assert.equal(isVisitTimePast('2026-12-16', '06:00', lateUtc), false);
  });
});

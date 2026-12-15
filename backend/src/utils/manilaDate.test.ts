import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { formatLongDate, isValidClockTime, isValidIsoDate, manilaToday } from './manilaDate';

describe('isValidClockTime', () => {
  it('accepts HH:MM on the 24-hour clock', () => {
    for (const time of ['00:00', '08:30', '12:00', '17:45', '23:59']) {
      assert.equal(isValidClockTime(time), true, time);
    }
  });

  it('rejects anything else', () => {
    for (const time of ['24:00', '08:60', '8:30', '08:30:00', '8:30 AM', '0830', 'noon', '', ' 08:30']) {
      assert.equal(isValidClockTime(time), false, time);
    }
  });
});

describe('isValidIsoDate', () => {
  it('accepts real calendar days', () => {
    for (const day of ['2026-12-15', '2024-02-29', '2026-01-01', '2026-12-31']) {
      assert.equal(isValidIsoDate(day), true, day);
    }
  });

  it('rejects days that do not exist or are badly written', () => {
    for (const day of [
      '2026-02-30',
      '2025-02-29',
      '2026-13-01',
      '2026-00-10',
      '2026-12-00',
      '2026-12-32',
      '2026-1-5',
      '12/15/2026',
      '2026-12-15T00:00:00Z',
      '',
      'tomorrow',
    ]) {
      assert.equal(isValidIsoDate(day), false, day);
    }
  });
});

describe('manilaToday', () => {
  it('rolls over at midnight in Manila (UTC+8), not at midnight UTC', () => {
    // 15:59 UTC on Dec 14 is 23:59 in Manila: still Dec 14.
    assert.equal(manilaToday(new Date('2026-12-14T15:59:59Z')), '2026-12-14');
    // One second later it is 00:00 on Dec 15 in Manila.
    assert.equal(manilaToday(new Date('2026-12-14T16:00:00Z')), '2026-12-15');
  });

  it('is a plain YYYY-MM-DD string', () => {
    assert.match(manilaToday(), /^\d{4}-\d{2}-\d{2}$/);
  });

  it('handles the year boundary', () => {
    assert.equal(manilaToday(new Date('2026-12-31T16:00:00Z')), '2027-01-01');
  });
});

describe('formatLongDate', () => {
  it('prints the same calendar day regardless of the server zone', () => {
    assert.equal(formatLongDate('2026-12-15'), 'Tuesday, December 15, 2026');
    assert.equal(formatLongDate('2027-01-01'), 'Friday, January 1, 2027');
  });

  it('returns unparseable input untouched', () => {
    assert.equal(formatLongDate('soon'), 'soon');
  });
});

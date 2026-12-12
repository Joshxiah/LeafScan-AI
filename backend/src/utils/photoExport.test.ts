/**
 * Tests for the "Download Photos" export rules: which folder a scan goes
 * in, how files and folders are named, the filter query params and the
 * metadata.csv escaping. No database or disk needed.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { ApiError } from './ApiError';
import {
  assignFolders,
  bucketForScan,
  csvCell,
  DEFAULT_LOW_CONFIDENCE_THRESHOLD,
  effectiveLabel,
  mapLimit,
  parseExportFilters,
  photoFileName,
  sanitizeFolderName,
  toCsv,
  UNKNOWN_FOLDER,
  UNKNOWN_KEY,
  zipFileName,
  type ScanLabelInput,
} from './photoExport';

function scan(overrides: Partial<ScanLabelInput> = {}): ScanLabelInput {
  return {
    predictedClass: 'southern_rust',
    predictedDisplayName: 'Southern Rust',
    reviewStatus: 'unreviewed',
    correctedClass: null,
    correctedDisplayName: null,
    confidence: 90,
    ...overrides,
  };
}

describe('bucketForScan', () => {
  test('a confident, unreviewed scan goes under the model label', () => {
    assert.deepEqual(bucketForScan(scan(), 70), { key: 'southern_rust', label: 'Southern Rust' });
  });

  test('exactly at the threshold counts as confident; just below does not', () => {
    assert.equal(bucketForScan(scan({ confidence: 70 }), 70).key, 'southern_rust');
    assert.equal(bucketForScan(scan({ confidence: 69.99 }), 70).key, UNKNOWN_KEY);
  });

  test('an unreviewed low-confidence scan goes to Unknown', () => {
    assert.equal(bucketForScan(scan({ confidence: 35 }), 70).key, UNKNOWN_KEY);
  });

  test('a CAO-confirmed scan skips the low-confidence rule', () => {
    const bucket = bucketForScan(scan({ confidence: 35, reviewStatus: 'confirmed' }), 70);
    assert.equal(bucket.key, 'southern_rust');
  });

  test('a corrected scan uses the corrected label, even at low confidence', () => {
    const bucket = bucketForScan(
      scan({
        confidence: 35,
        reviewStatus: 'corrected',
        correctedClass: 'gray_leaf_spot',
        correctedDisplayName: 'Gray Leaf Spot',
      }),
      70
    );
    assert.deepEqual(bucket, { key: 'gray_leaf_spot', label: 'Gray Leaf Spot' });
  });

  test('"corrected" with a class that is not in the library falls to Unknown, not to the model label', () => {
    const bucket = bucketForScan(
      scan({ reviewStatus: 'corrected', correctedClass: 'gone_class', correctedDisplayName: null }),
      70
    );
    assert.equal(bucket.key, UNKNOWN_KEY);
  });

  test('a label the disease library does not know is Unknown', () => {
    assert.equal(
      bucketForScan(scan({ predictedDisplayName: null, reviewStatus: 'confirmed' }), 70).key,
      UNKNOWN_KEY
    );
    assert.equal(bucketForScan(scan({ predictedClass: null }), 70).key, UNKNOWN_KEY);
  });

  test('threshold 0 turns the low-confidence rule off', () => {
    assert.equal(bucketForScan(scan({ confidence: 1 }), 0).key, 'southern_rust');
  });
});

describe('effectiveLabel', () => {
  test('keeps the label even when the scan is later filed as Unknown for low confidence', () => {
    const low = scan({ confidence: 20 });
    assert.equal(bucketForScan(low, 70).key, UNKNOWN_KEY);
    assert.equal(effectiveLabel(low)?.key, 'southern_rust');
  });

  test('is null when there is no usable label', () => {
    assert.equal(effectiveLabel(scan({ predictedDisplayName: null })), null);
  });
});

describe('sanitizeFolderName', () => {
  test('replaces spaces with underscores', () => {
    assert.equal(sanitizeFolderName('Southern Rust'), 'Southern_Rust');
    assert.equal(sanitizeFolderName('Gray Leaf Spot'), 'Gray_Leaf_Spot');
    assert.equal(sanitizeFolderName('Healthy'), 'Healthy');
  });

  test('removes slashes, dots, accents and other special characters', () => {
    assert.equal(sanitizeFolderName('../../Leaf/Blight (NLB)!'), 'Leaf_Blight_NLB');
    assert.equal(sanitizeFolderName('Santo Niño'), 'Santo_Nino');
    assert.equal(sanitizeFolderName('  --Corn  Rust--  '), 'Corn_Rust');
  });

  test('never returns an empty name or a path-like one', () => {
    assert.equal(sanitizeFolderName('!!!'), 'Unnamed');
    assert.equal(sanitizeFolderName(''), 'Unnamed');
    assert.doesNotMatch(sanitizeFolderName('a/b\\c:d*e?f"g<h>i|j'), /[\\/:*?"<>|\s.]/);
  });

  test('is capped in length', () => {
    assert.ok(sanitizeFolderName('x'.repeat(500)).length <= 60);
  });
});

describe('assignFolders', () => {
  test('names each bucket from its display name; Unknown has its fixed folder', () => {
    const folders = assignFolders([
      { key: 'southern_rust', label: 'Southern Rust' },
      { key: 'healthy', label: 'Healthy' },
      { key: UNKNOWN_KEY, label: 'Unknown / low confidence' },
    ]);
    assert.equal(folders.get('southern_rust'), 'Southern_Rust');
    assert.equal(folders.get('healthy'), 'Healthy');
    assert.equal(folders.get(UNKNOWN_KEY), UNKNOWN_FOLDER);
  });

  test('two diseases with the same display name do not share a folder', () => {
    const folders = assignFolders([
      { key: 'rust_a', label: 'Leaf Rust' },
      { key: 'rust_b', label: 'Leaf  Rust' },
    ]);
    assert.equal(folders.get('rust_a'), 'Leaf_Rust');
    assert.equal(folders.get('rust_b'), 'Leaf_Rust_rust_b');
    assert.notEqual(folders.get('rust_a'), folders.get('rust_b'));
  });

  test('a disease cannot take over the Unknown folder name', () => {
    const folders = assignFolders([{ key: 'odd', label: 'Unknown or Low Confidence' }]);
    assert.notEqual(folders.get('odd')?.toLowerCase(), UNKNOWN_FOLDER.toLowerCase());
  });

  test('a repeated key keeps its first folder', () => {
    const folders = assignFolders([
      { key: 'healthy', label: 'Healthy' },
      { key: 'healthy', label: 'Healthy' },
    ]);
    assert.equal(folders.size, 1);
  });
});

describe('file and zip names', () => {
  const when = new Date('2026-12-10T23:30:00Z');

  test('<date>_<scanId>_<confidence>.<ext>', () => {
    assert.equal(photoFileName(when, 431, 87.4, 'uploads/abc.jpg'), '2026-12-10_431_87.jpg');
    assert.equal(photoFileName(when, 7, 87.5, 'uploads/abc.JPG'), '2026-12-10_7_88.jpg');
  });

  test('keeps the real extension instead of forcing .jpg', () => {
    assert.equal(photoFileName(when, 1, 50, 'uploads/a.png'), '2026-12-10_1_50.png');
    assert.equal(photoFileName(when, 1, 50, 'uploads/a.webp'), '2026-12-10_1_50.webp');
  });

  test('an odd or missing extension falls back to .jpg', () => {
    assert.equal(photoFileName(when, 1, 50, 'uploads/a.exe'), '2026-12-10_1_50.jpg');
    assert.equal(photoFileName(when, 1, 50, 'uploads/noext'), '2026-12-10_1_50.jpg');
  });

  test('the date is the UTC day, like the Detections page filter', () => {
    assert.equal(photoFileName(new Date('2026-12-10T16:30:00Z'), 1, 50, 'a.jpg').slice(0, 10), '2026-12-10');
  });

  test('zip names', () => {
    const today = new Date('2026-12-12T08:00:00Z');
    assert.equal(zipFileName(today), 'leafscan-photos_2026-12-12.zip');
    assert.equal(zipFileName(today, 'Southern_Rust'), 'leafscan-photos_Southern_Rust_2026-12-12.zip');
  });
});

describe('csv', () => {
  test('plain values are left alone; empty for null / undefined', () => {
    assert.equal(csvCell('Balangasan'), 'Balangasan');
    assert.equal(csvCell(87.4), '87.4');
    assert.equal(csvCell(null), '');
    assert.equal(csvCell(undefined), '');
  });

  test('quotes commas, quotes and line breaks', () => {
    assert.equal(csvCell('Brgy. San Jose, Pagadian'), '"Brgy. San Jose, Pagadian"');
    assert.equal(csvCell('say "hi"'), '"say ""hi"""');
    assert.equal(csvCell('a\nb'), '"a\nb"');
  });

  test('defuses spreadsheet formulas in text', () => {
    assert.equal(csvCell('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
    assert.equal(csvCell('+1'), "'+1");
    assert.equal(csvCell('@SUM(A1)'), "'@SUM(A1)");
    assert.equal(csvCell('-cmd'), "'-cmd");
  });

  test('a negative NUMBER is not mangled (only text is guarded)', () => {
    assert.equal(csvCell(-5), '-5');
  });

  test('toCsv has a BOM, a header, CRLF line ends and one row per input', () => {
    const csv = toCsv(['a', 'b'], [[1, 'x,y'], [2, null]]);
    assert.equal(csv, '﻿a,b\r\n1,"x,y"\r\n2,\r\n');
  });
});

describe('parseExportFilters', () => {
  test('nothing given: defaults', () => {
    assert.deepEqual(parseExportFilters({}), {
      from: undefined,
      to: undefined,
      barangay: undefined,
      minConfidence: undefined,
      lowConfidenceThreshold: DEFAULT_LOW_CONFIDENCE_THRESHOLD,
      reportedOnly: false,
    });
    assert.equal(DEFAULT_LOW_CONFIDENCE_THRESHOLD, 70);
  });

  test('reads every filter, and blank strings mean "not set"', () => {
    const filters = parseExportFilters({
      from: '2026-12-01',
      to: '2026-12-10',
      barangay: ' Balangasan ',
      minConfidence: '50',
      threshold: '60',
      reportedOnly: 'true',
    });
    assert.equal(filters.from, '2026-12-01');
    assert.equal(filters.to, '2026-12-10');
    assert.equal(filters.barangay, 'Balangasan');
    assert.equal(filters.minConfidence, 50);
    assert.equal(filters.lowConfidenceThreshold, 60);
    assert.equal(filters.reportedOnly, true);

    assert.equal(parseExportFilters({ from: '', barangay: '  ', minConfidence: '' }).from, undefined);
    assert.equal(parseExportFilters({ minConfidence: '0' }).minConfidence, 0);
    assert.equal(parseExportFilters({ reportedOnly: '1' }).reportedOnly, true);
    assert.equal(parseExportFilters({ reportedOnly: 'no' }).reportedOnly, false);
  });

  test('rejects bad input with a 400', () => {
    const bad = [
      { from: '12/01/2026' },
      { to: '2026-13-45' },
      { from: '2026-12-10', to: '2026-12-01' },
      { minConfidence: '101' },
      { minConfidence: '-1' },
      { minConfidence: 'abc' },
      { threshold: '150' },
      { barangay: 'x'.repeat(151) },
    ];
    for (const query of bad) {
      assert.throws(
        () => parseExportFilters(query),
        (error: unknown) => error instanceof ApiError && error.statusCode === 400,
        JSON.stringify(query)
      );
    }
  });

  test('array / object params (?from=a&from=b) are ignored, not crashed on', () => {
    assert.equal(parseExportFilters({ from: ['2026-01-01', '2026-01-02'] }).from, undefined);
  });
});

describe('mapLimit', () => {
  test('keeps input order and never runs more than `limit` at once', async () => {
    let running = 0;
    let peak = 0;
    const result = await mapLimit([5, 1, 4, 2, 3, 6, 7], 3, async (n) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((resolve) => setTimeout(resolve, n));
      running--;
      return n * 10;
    });
    assert.deepEqual(result, [50, 10, 40, 20, 30, 60, 70]);
    assert.ok(peak <= 3, `peak concurrency was ${peak}`);
  });

  test('an empty list is fine', async () => {
    assert.deepEqual(await mapLimit([], 4, async (n: number) => n), []);
  });
});

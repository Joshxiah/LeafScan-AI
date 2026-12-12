/**
 * Tests for the "Download Photos" export rules: which folder a scan goes
 * in, how files and folders are named, the filter query params and the
 * metadata.csv escaping. No database or disk needed.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { ApiError } from './ApiError';
import {
  csvCell,
  decideExport,
  EXPORT_CLASSES,
  findExportClass,
  formatIds,
  hasPhotoExtension,
  mapLimit,
  paginate,
  parseExportFilters,
  parsePaging,
  partitionScans,
  photoFileName,
  resolveExportClass,
  toCsv,
  zipFileName,
  type ScanForExport,
} from './photoExport';

function scan(overrides: Partial<ScanForExport> = {}): ScanForExport {
  return {
    predictedClass: 'southern_rust',
    reviewStatus: 'unreviewed',
    correctedClass: null,
    confidence: 90,
    ...overrides,
  };
}

describe('EXPORT_CLASSES', () => {
  test('is exactly the 4 folders, with these names', () => {
    assert.deepEqual(
      EXPORT_CLASSES.map((c) => c.folder),
      ['Gray_Leaf_Spot', 'Healthy_Corn_Leaf', 'Northern_Leaf_Blight', 'Southern_Rust']
    );
    assert.deepEqual(
      EXPORT_CLASSES.map((c) => c.key),
      ['gray_leaf_spot', 'healthy', 'northern_leaf_blight', 'southern_rust']
    );
  });

  test('there is no Unknown / low-confidence folder', () => {
    assert.equal(EXPORT_CLASSES.length, 4);
    for (const c of EXPORT_CLASSES) assert.doesNotMatch(c.folder, /unknown|low/i);
  });

  test('folder names are safe inside a ZIP: letters, digits and underscores only', () => {
    for (const c of EXPORT_CLASSES) assert.match(c.folder, /^[A-Za-z0-9_]+$/);
  });

  test('the model\'s "not_corn" label, and anything else, has no folder', () => {
    assert.equal(findExportClass('not_corn'), undefined);
    assert.equal(findExportClass('unknown'), undefined);
    assert.equal(findExportClass(''), undefined);
    assert.equal(findExportClass(null), undefined);
    assert.equal(findExportClass(undefined), undefined);
    assert.equal(findExportClass('healthy')?.folder, 'Healthy_Corn_Leaf');
  });
});

describe('findExportClass: labels are matched forgivingly', () => {
  test('any case / spacing / separator of a class_label, display name or folder name', () => {
    for (const spelling of [
      'gray_leaf_spot',
      'Gray Leaf Spot',
      'GRAY-LEAF-SPOT',
      '  gray leaf spot  ',
      'Gray_Leaf_Spot',
      'grayleafspot',
    ]) {
      assert.equal(findExportClass(spelling)?.key, 'gray_leaf_spot', JSON.stringify(spelling));
    }
    for (const spelling of ['healthy', 'Healthy', 'HEALTHY', 'Healthy Corn Leaf', 'healthy_corn_leaf']) {
      assert.equal(findExportClass(spelling)?.key, 'healthy', JSON.stringify(spelling));
    }
    for (const spelling of ['southern_rust', 'Southern Rust', 'southern-rust']) {
      assert.equal(findExportClass(spelling)?.key, 'southern_rust', JSON.stringify(spelling));
    }
    for (const spelling of ['northern_leaf_blight', 'Northern Leaf Blight', 'northern leaf  blight']) {
      assert.equal(findExportClass(spelling)?.key, 'northern_leaf_blight', JSON.stringify(spelling));
    }
  });

  test('the old name of Southern Rust still maps (scans saved before the rename migration)', () => {
    assert.equal(findExportClass('common_rust')?.key, 'southern_rust');
    assert.equal(findExportClass('Common Rust')?.key, 'southern_rust');
  });

  test('look-alikes and partial names are NOT matched (no guessing)', () => {
    for (const text of ['unhealthy', 'gray leaf', 'rust', 'blight', 'leaf spot', 'not_corn', 'corn', 'x']) {
      assert.equal(findExportClass(text), undefined, text);
    }
  });
});

describe('decideExport', () => {
  // ---- final label: reviewed label wins, otherwise the model's, any confidence ----
  test('an unreviewed photo goes under the model\'s label whatever its confidence (no Min confidence set)', () => {
    for (const confidence of [0, 12, 69.99, 70, 99.9]) {
      const outcome = decideExport(scan({ confidence }));
      assert.equal(outcome.status, 'included', String(confidence));
      if (outcome.status === 'included') {
        assert.equal(outcome.exportClass.key, 'southern_rust');
        assert.equal(outcome.reviewed, false);
        assert.equal(outcome.reviewedClass, null);
        assert.equal(outcome.modelClass?.key, 'southern_rust');
      }
    }
  });

  test('a confirmed photo goes under its label; it counts as reviewed', () => {
    const outcome = decideExport(scan({ reviewStatus: 'confirmed', confidence: 12 }));
    assert.equal(outcome.status, 'included');
    if (outcome.status === 'included') {
      assert.equal(outcome.exportClass.key, 'southern_rust');
      assert.equal(outcome.reviewed, true);
      assert.equal(outcome.reviewedClass?.key, 'southern_rust');
    }
  });

  test('a corrected photo goes in the CORRECTED folder; the model\'s class is kept as modelClass', () => {
    const outcome = decideExport(
      scan({ reviewStatus: 'corrected', correctedClass: 'gray_leaf_spot', confidence: 5 })
    );
    assert.equal(outcome.status, 'included');
    if (outcome.status === 'included') {
      assert.equal(outcome.exportClass.folder, 'Gray_Leaf_Spot');
      assert.equal(outcome.reviewed, true);
      assert.equal(outcome.reviewedClass?.key, 'gray_leaf_spot');
      assert.equal(outcome.modelClass?.key, 'southern_rust');
    }
  });

  test('a stale correctedClass is ignored unless the status is "corrected"', () => {
    for (const reviewStatus of ['unreviewed', 'confirmed'] as const) {
      const outcome = decideExport(scan({ reviewStatus, correctedClass: 'gray_leaf_spot' }));
      assert.equal(outcome.status === 'included' && outcome.exportClass.key, 'southern_rust', reviewStatus);
    }
  });

  // ---- messy labels are normalized, never silently dropped ----
  test('a label in another spelling is normalized to the right class', () => {
    const outcome = decideExport(scan({ predictedClass: 'Gray Leaf Spot' }));
    assert.equal(outcome.status === 'included' && outcome.exportClass.key, 'gray_leaf_spot');

    const corrected = decideExport(scan({ reviewStatus: 'corrected', correctedClass: 'HEALTHY CORN LEAF' }));
    assert.equal(corrected.status === 'included' && corrected.exportClass.key, 'healthy');
  });

  test('an unreadable model label falls back to the scan\'s disease (the link the Detections page uses)', () => {
    const outcome = decideExport(scan({ predictedClass: 'gray leaf spot??', diseaseClass: 'gray_leaf_spot' }));
    assert.equal(outcome.status === 'included' && outcome.exportClass.key, 'gray_leaf_spot');
  });

  test('the model label wins over the disease link when both are readable', () => {
    const outcome = decideExport(scan({ predictedClass: 'southern_rust', diseaseClass: 'healthy' }));
    assert.equal(outcome.status === 'included' && outcome.exportClass.key, 'southern_rust');
  });

  test('a label that is none of the 4 is UNMAPPED (reported, never filed under a guess), at any confidence', () => {
    for (const predictedClass of ['not_corn', 'mystery', '', null]) {
      for (const confidence of [1, 99]) {
        const outcome = decideExport(scan({ predictedClass, confidence }));
        assert.equal(outcome.status, 'unmapped', `${predictedClass} @ ${confidence}`);
        if (outcome.status === 'unmapped') assert.match(outcome.reason, /not one of the 4 classes/);
      }
    }
  });

  test('a reviewed photo whose final label is none of the 4 is unmapped too', () => {
    assert.equal(decideExport(scan({ reviewStatus: 'confirmed', predictedClass: 'not_corn' })).status, 'unmapped');
  });

  test('a correction that is not a class is UNMAPPED, not filed under the class the reviewer rejected', () => {
    for (const correctedClass of [null, '', 'not_corn', 'bogus']) {
      const outcome = decideExport(scan({ reviewStatus: 'corrected', correctedClass, diseaseClass: 'southern_rust' }));
      assert.equal(outcome.status, 'unmapped', String(correctedClass));
      if (outcome.status === 'unmapped') assert.match(outcome.reason, /corrected class/);
    }
  });

  // ---- the optional Min confidence filter ----
  test('Min confidence: an unreviewed photo below it is hidden; exactly at it is included', () => {
    assert.equal(decideExport(scan({ confidence: 69.99 }), 70).status, 'hidden');
    assert.equal(decideExport(scan({ confidence: 70 }), 70).status, 'included');
    assert.equal(decideExport(scan({ confidence: 1 }), 0).status, 'included');
    assert.equal(decideExport(scan({ confidence: 50 }), 51).status, 'hidden');
  });

  test('Min confidence never hides a reviewed photo, even at 100', () => {
    assert.equal(decideExport(scan({ reviewStatus: 'confirmed', confidence: 1 }), 100).status, 'included');
    assert.equal(
      decideExport(scan({ reviewStatus: 'corrected', correctedClass: 'healthy', confidence: 1 }), 100).status,
      'included'
    );
  });

  test('a missing / NaN confidence is hidden by the filter, never let through it; with no filter it stays in', () => {
    assert.equal(decideExport(scan({ confidence: Number.NaN }), 0).status, 'hidden');
    assert.equal(decideExport(scan({ confidence: Number.NaN })).status, 'included');
  });

  test('an unmapped label is reported as unmapped even when the filter would also hide it', () => {
    assert.equal(decideExport(scan({ predictedClass: 'mystery', confidence: 10 }), 70).status, 'unmapped');
  });
});

describe('partitionScans', () => {
  const classes = ['southern_rust', 'Healthy Corn Leaf', 'not_corn', null];
  const statuses = ['unreviewed', 'confirmed', 'corrected'] as const;
  const corrections = [null, 'gray_leaf_spot', 'bogus'];
  const confidences = [0, 35, 69.99, 70, 99.5];

  const everyScan: ScanForExport[] = [];
  for (const predictedClass of classes) {
    for (const reviewStatus of statuses) {
      for (const correctedClass of corrections) {
        for (const confidence of confidences) {
          everyScan.push({ predictedClass, reviewStatus, correctedClass, confidence });
        }
      }
    }
  }

  test('folders + hidden + unmapped always add up to the number of scans, and only the 4 folders exist', () => {
    for (const minConfidence of [undefined, 0, 35, 70, 99.5, 100]) {
      const { included, hiddenByConfidence, unmapped } = partitionScans(everyScan, minConfidence);

      const perFolder = new Map<string, number>(EXPORT_CLASSES.map((c) => [c.key, 0]));
      for (const { decision } of included) {
        perFolder.set(decision.exportClass.key, (perFolder.get(decision.exportClass.key) ?? 0) + 1);
      }

      assert.equal(perFolder.size, 4, `min ${minConfidence}: only the 4 folders exist`);
      const inFolders = [...perFolder.values()].reduce((a, b) => a + b, 0);
      assert.equal(inFolders, included.length, `min ${minConfidence}`);
      assert.equal(inFolders + hiddenByConfidence + unmapped.length, everyScan.length, `min ${minConfidence}`);
    }
  });

  test('with no Min confidence NOTHING is hidden: every scan with a readable label is in a folder', () => {
    const { included, hiddenByConfidence, unmapped } = partitionScans(everyScan);
    assert.equal(hiddenByConfidence, 0);
    assert.equal(included.length, everyScan.length - unmapped.length);
    // a scan is unmapped exactly when its FINAL label is not one of the 4
    for (const { scan: item } of unmapped) {
      const finalLabel = item.reviewStatus === 'corrected' ? item.correctedClass : item.predictedClass;
      assert.equal(findExportClass(finalLabel), undefined);
    }
  });

  test('is exactly decideExport applied to each scan (one shared rule)', () => {
    const { included } = partitionScans(everyScan, 70);
    const expected = everyScan.filter((s) => decideExport(s, 70).status === 'included');
    assert.deepEqual(
      included.map((item) => item.scan),
      expected
    );
  });

  test('raising Min confidence only ever hides UNREVIEWED photos', () => {
    const reviewedIncluded = (min?: number) =>
      partitionScans(everyScan, min).included.filter((i) => i.decision.reviewed).length;
    assert.equal(reviewedIncluded(undefined), reviewedIncluded(100));

    const total = (min?: number) => partitionScans(everyScan, min).included.length;
    assert.ok(total(undefined) > total(70));
    assert.ok(total(70) > total(100));
  });

  test('the folder totals are the same however the scans are ordered (so ZIPs and the table agree)', () => {
    const count = (scans: ScanForExport[]) =>
      partitionScans(scans, 70).included.reduce<Record<string, number>>((acc, { decision }) => {
        acc[decision.exportClass.key] = (acc[decision.exportClass.key] ?? 0) + 1;
        return acc;
      }, {});
    assert.deepEqual(count(everyScan), count([...everyScan].reverse()));
  });

  test('an empty list', () => {
    assert.deepEqual(partitionScans([], 70), { included: [], hiddenByConfidence: 0, unmapped: [] });
  });
});

describe('formatIds', () => {
  test('lists ids, capping the list', () => {
    assert.equal(formatIds([]), '');
    assert.equal(formatIds([4, 8, 15]), '4, 8, 15');
    assert.equal(formatIds([1, 2, 3, 4, 5], 3), '1, 2, 3 (+2 more)');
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
  test('nothing given: no filters at all - Min confidence is NOT set, so nothing is hidden', () => {
    assert.deepEqual(parseExportFilters({}), {
      from: undefined,
      to: undefined,
      barangay: undefined,
      minConfidence: undefined,
      reportedOnly: false,
    });
  });

  test('reads every filter, and blank strings mean "not set"', () => {
    const filters = parseExportFilters({
      from: '2026-12-01',
      to: '2026-12-10',
      barangay: ' Balangasan ',
      minConfidence: '50',
      reportedOnly: 'true',
    });
    assert.equal(filters.from, '2026-12-01');
    assert.equal(filters.to, '2026-12-10');
    assert.equal(filters.barangay, 'Balangasan');
    assert.equal(filters.minConfidence, 50);
    assert.equal(filters.reportedOnly, true);

    assert.equal(parseExportFilters({ from: '', barangay: '  ', minConfidence: '' }).from, undefined);
    assert.equal(parseExportFilters({ minConfidence: '0' }).minConfidence, 0);
    assert.equal(parseExportFilters({ minConfidence: '100' }).minConfidence, 100);
    assert.equal(parseExportFilters({ minConfidence: '' }).minConfidence, undefined);
    // The old second field ("Low-confidence limit", ?threshold=) is gone: ignored, not an error.
    assert.equal(parseExportFilters({ threshold: '10' }).minConfidence, undefined);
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

// ------------------------------------------------------------
// The "view photos" modal: one folder, a page at a time
// ------------------------------------------------------------

describe('parsePaging', () => {
  test('defaults to page 1, 24 per page', () => {
    assert.deepEqual(parsePaging({}), { page: 1, limit: 24 });
  });

  test('reads page and limit', () => {
    assert.deepEqual(parsePaging({ page: '3', limit: '60' }), { page: 3, limit: 60 });
  });

  test('rejects a bad page or limit with a 400', () => {
    const bad: Record<string, unknown>[] = [
      { page: '0' },
      { page: '-1' },
      { page: '1.5' },
      { page: 'abc' },
      { limit: '0' },
      { limit: '61' },
      { limit: '2.5' },
      { limit: 'many' },
    ];
    for (const query of bad) {
      assert.throws(
        () => parsePaging(query),
        (error: unknown) => error instanceof ApiError && error.statusCode === 400,
        JSON.stringify(query)
      );
    }
  });

  test('array / object params are ignored, not crashed on', () => {
    assert.deepEqual(parsePaging({ page: ['2', '3'] }), { page: 1, limit: 24 });
  });
});

describe('paginate', () => {
  const items = Array.from({ length: 33 }, (_, i) => i + 1);

  test('first page of 33 items, 24 per page', () => {
    const result = paginate(items, 1, 24);
    assert.equal(result.items.length, 24);
    assert.equal(result.items[0], 1);
    assert.equal(result.total, 33);
    assert.equal(result.totalPages, 2);
    assert.equal(result.hasMore, true);
  });

  test('the last page is short and has no more', () => {
    const result = paginate(items, 2, 24);
    assert.deepEqual(result.items, [25, 26, 27, 28, 29, 30, 31, 32, 33]);
    assert.equal(result.hasMore, false);
  });

  test('every page together is the whole list, once, in order', () => {
    const seen: number[] = [];
    for (let page = 1; page <= 4; page++) seen.push(...paginate(items, page, 10).items);
    assert.deepEqual(seen, items);
  });

  test('an exact multiple has no empty trailing page', () => {
    const result = paginate([1, 2, 3, 4], 2, 2);
    assert.deepEqual(result.items, [3, 4]);
    assert.equal(result.hasMore, false);
    assert.equal(result.totalPages, 2);
  });

  test('a page past the end is empty but still reports the total', () => {
    const result = paginate(items, 9, 24);
    assert.deepEqual(result.items, []);
    assert.equal(result.total, 33);
    assert.equal(result.hasMore, false);
  });

  test('an empty list', () => {
    const result = paginate([], 1, 24);
    assert.deepEqual(result.items, []);
    assert.equal(result.total, 0);
    assert.equal(result.totalPages, 0);
    assert.equal(result.hasMore, false);
  });
});

describe('resolveExportClass', () => {
  test('finds a folder by its key (what the page sends)', () => {
    assert.equal(resolveExportClass('gray_leaf_spot')?.folder, 'Gray_Leaf_Spot');
    assert.equal(resolveExportClass('healthy')?.folder, 'Healthy_Corn_Leaf');
  });

  test('finds a folder by its ZIP folder name', () => {
    assert.equal(resolveExportClass('Southern_Rust')?.key, 'southern_rust');
    assert.equal(resolveExportClass('Northern_Leaf_Blight')?.key, 'northern_leaf_blight');
  });

  test('is an exact match: no case folding, no partial match', () => {
    assert.equal(resolveExportClass('SOUTHERN_RUST'), undefined);
    assert.equal(resolveExportClass('southern_rust '), undefined);
    assert.equal(resolveExportClass('southern'), undefined);
    assert.equal(resolveExportClass(''), undefined);
  });

  test('the old Unknown folder no longer exists', () => {
    assert.equal(resolveExportClass('unknown'), undefined);
    assert.equal(resolveExportClass('Unknown_or_Low_Confidence'), undefined);
  });
});

describe('hasPhotoExtension', () => {
  test('accepts the photo types, any case, with or without a folder', () => {
    for (const name of ['a.jpg', 'A.JPG', 'uploads/b.jpeg', 'c.png', 'uploads/d.WEBP']) {
      assert.equal(hasPhotoExtension(name), true, name);
    }
  });

  test('rejects anything else', () => {
    for (const name of ['a.gif', 'a.svg', 'a.html', 'a', 'a.jpg.exe', '']) {
      assert.equal(hasPhotoExtension(name), false, name);
    }
  });
});

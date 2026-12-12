/**
 * Saving a treatment in one language must never change the other.
 *
 * These run the REAL recommendation service against an in-memory table:
 * `pool.query` is replaced by a small fake that understands exactly the
 * statements the service sends (SELECT one / SELECT list / INSERT /
 * UPDATE ... SET col = ?, ... / DELETE). If the service ever goes back
 * to a clever SET expression (the old `title_ceb = IF(...)` wipe), the
 * fake refuses to parse it and the test fails.
 */

import { test, describe, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

import { pool } from '../config/database';
import * as recommendationService from './recommendation.service';
import { updateRecommendationSchema, createRecommendationSchema, validate } from '../utils/validation';
import { ApiError } from '../utils/ApiError';

type Row = Record<string, string | number | null>;

let table: Row[] = [];
let nextId = 1;
const updates: string[] = [];

function seedRow(overrides: Row = {}): Row {
  const row: Row = {
    id: nextId++,
    disease_id: 1,
    title: 'Fungicide Application',
    title_ceb: 'Pag-spray og Fungicide',
    recommendation_text: 'Apply azoxystrobin when lesions reach the ear leaf.',
    recommendation_text_ceb: 'Ipa-spray ang azoxystrobin kung moabot na ang samad sa dahon sa mais.',
    application_method: 'Spray in the early morning.',
    application_method_ceb: 'I-spray sa buntag.',
    preventive_measures: 'Rotate crops.',
    preventive_measures_ceb: 'Usba ang tanom kada panahon.',
    control_level: 'chemical',
    created_by: 1,
    is_active: 1,
    created_at: new Date('2026-12-01T00:00:00Z') as unknown as string,
    ...overrides,
  };
  table.push(row);
  return row;
}

function viewOf(row: Row) {
  return { ...row, disease_name: 'Gray Leaf Spot', class_label: 'gray_leaf_spot' };
}

// The service calls pool.query(sql, params) and reads [rows] or [header].
(pool as unknown as { query: (sql: string, params?: unknown[]) => Promise<unknown[]> }).query =
  async (sql: string, params: unknown[] = []) => {
    const text = sql.replace(/\s+/g, ' ').trim();

    if (text.startsWith('SELECT id FROM diseases')) {
      return [[{ id: 1 }]];
    }
    if (text.startsWith('SELECT id FROM treatment_recommendations')) {
      return [table.filter((r) => r.id === params[0]).map((r) => ({ id: r.id }))];
    }
    if (text.startsWith('SELECT tr.id')) {
      if (text.includes('WHERE tr.id = ?')) {
        return [table.filter((r) => r.id === params[0]).map(viewOf)];
      }
      return [table.map(viewOf)];
    }
    if (text.startsWith('INSERT INTO treatment_recommendations')) {
      const columns = /\(([^)]+)\) VALUES/.exec(text)![1].split(',').map((c) => c.trim());
      const row: Row = { id: nextId++, created_at: new Date() as unknown as string };
      columns.forEach((column, i) => {
        row[column] = params[i] as string | number | null;
      });
      table.push(row);
      return [{ insertId: row.id, affectedRows: 1 }];
    }
    if (text.startsWith('UPDATE treatment_recommendations SET')) {
      updates.push(text);
      const setList = /SET (.+) WHERE id = \?$/.exec(text)![1].split(', ');
      const id = params[params.length - 1];
      const row = table.find((r) => r.id === id)!;
      setList.forEach((piece, i) => {
        const match = /^(\w+) = \?$/.exec(piece);
        assert.ok(match, `unexpected SET expression: "${piece}"`);
        row[match[1]] = params[i] as string | number | null;
      });
      return [{ affectedRows: 1 }];
    }
    if (text.startsWith('DELETE FROM treatment_recommendations')) {
      const before = table.length;
      table = table.filter((r) => r.id !== params[0]);
      return [{ affectedRows: before - table.length }];
    }
    throw new Error(`Unexpected SQL in test: ${text}`);
  };

beforeEach(() => {
  table = [];
  nextId = 1;
  updates.length = 0;
});

after(async () => {
  // The pool never connected (query is faked), but close it so the runner exits.
  await pool.end();
});

describe('saving one language never changes the other', () => {
  test('editing the English text leaves every Cebuano field exactly as it was', async () => {
    const row = seedRow();
    const cebBefore = {
      title: row.title_ceb,
      text: row.recommendation_text_ceb,
      method: row.application_method_ceb,
      prevent: row.preventive_measures_ceb,
    };

    // What the admin form sends when only English was edited.
    const input = validate(updateRecommendationSchema, {
      title: 'Fungicide Spray',
      recommendationText: 'Apply azoxystrobin at first sign of lesions.',
      applicationMethod: 'Spray in the late afternoon.',
      preventiveMeasures: 'Rotate with legumes.',
      controlLevel: 'chemical',
    });
    const saved = await recommendationService.updateRecommendation(row.id as number, input);

    assert.equal(saved.title, 'Fungicide Spray');
    assert.equal(saved.recommendationText, 'Apply azoxystrobin at first sign of lesions.');
    assert.equal(saved.titleCeb, cebBefore.title);
    assert.equal(saved.recommendationTextCeb, cebBefore.text);
    assert.equal(saved.applicationMethodCeb, cebBefore.method);
    assert.equal(saved.preventiveMeasuresCeb, cebBefore.prevent);
    assert.ok(updates.every((sql) => !sql.includes('_ceb')), 'English save must not mention *_ceb');
  });

  test('clearing an optional English field does not erase its Cebuano text', async () => {
    const row = seedRow();
    const input = validate(updateRecommendationSchema, { applicationMethod: '' });
    const saved = await recommendationService.updateRecommendation(row.id as number, input);

    assert.equal(saved.applicationMethod, null);
    assert.equal(saved.applicationMethodCeb, 'I-spray sa buntag.');
  });

  test('editing only the Cebuano text leaves every English field exactly as it was', async () => {
    const row = seedRow();
    const input = validate(updateRecommendationSchema, {
      titleCeb: 'Pag-spray sa Fungicide',
      recommendationTextCeb: 'Ipa-spray ang azoxystrobin sa unang timaan sa samad.',
      applicationMethodCeb: 'I-spray sa hapon.',
      preventiveMeasuresCeb: 'Puli-puli sa tanom nga dili daruhon.',
    });
    const saved = await recommendationService.updateRecommendation(row.id as number, input);

    assert.equal(saved.titleCeb, 'Pag-spray sa Fungicide');
    assert.equal(saved.recommendationTextCeb, 'Ipa-spray ang azoxystrobin sa unang timaan sa samad.');
    assert.equal(saved.title, 'Fungicide Application');
    assert.equal(saved.recommendationText, 'Apply azoxystrobin when lesions reach the ear leaf.');
    assert.equal(saved.applicationMethod, 'Spray in the early morning.');
    assert.equal(saved.preventiveMeasures, 'Rotate crops.');
    assert.ok(
      updates.every((sql) => !/\b(title|recommendation_text|application_method|preventive_measures) = \?/.test(sql)),
      'Cebuano save must not write the English columns'
    );
  });

  test('an empty Cebuano value is stored as NULL (the app then falls back to English)', async () => {
    const row = seedRow();
    const input = validate(updateRecommendationSchema, { titleCeb: '', preventiveMeasuresCeb: '  ' });
    const saved = await recommendationService.updateRecommendation(row.id as number, input);

    assert.equal(saved.titleCeb, null);
    assert.equal(saved.preventiveMeasuresCeb, null);
    assert.equal(saved.title, 'Fungicide Application');
    assert.equal(saved.recommendationTextCeb, 'Ipa-spray ang azoxystrobin kung moabot na ang samad sa dahon sa mais.');
  });

  test('Deactivate / Reactivate touches only is_active, so both languages stay', async () => {
    const row = seedRow();
    const off = await recommendationService.updateRecommendation(
      row.id as number,
      validate(updateRecommendationSchema, { isActive: false })
    );
    assert.equal(off.isActive, false);
    assert.equal(off.titleCeb, 'Pag-spray og Fungicide');
    assert.equal(off.title, 'Fungicide Application');

    const on = await recommendationService.updateRecommendation(
      row.id as number,
      validate(updateRecommendationSchema, { isActive: true })
    );
    assert.equal(on.isActive, true);
    assert.equal(on.recommendationTextCeb, 'Ipa-spray ang azoxystrobin kung moabot na ang samad sa dahon sa mais.');
  });

  test('Delete removes the one record, both languages together', async () => {
    const row = seedRow();
    seedRow({ title: 'Other' });
    await recommendationService.deleteRecommendation(row.id as number);

    const left = await recommendationService.listRecommendations();
    assert.equal(left.length, 1);
    assert.equal(left[0].title, 'Other');
    await assert.rejects(() => recommendationService.deleteRecommendation(row.id as number), ApiError);
  });
});

describe('create', () => {
  test('English only: the Cebuano fields start empty (nothing is auto-filled)', async () => {
    const input = validate(createRecommendationSchema, {
      diseaseId: 1,
      title: 'Crop Rotation',
      recommendationText: 'Rotate with a non-host crop.',
    });
    const created = await recommendationService.createRecommendation(input, 7);

    assert.equal(created.title, 'Crop Rotation');
    assert.equal(created.titleCeb, null);
    assert.equal(created.recommendationTextCeb, null);
    assert.equal(created.applicationMethodCeb, null);
    assert.equal(created.preventiveMeasuresCeb, null);
  });

  test('both languages typed by the admin are saved as typed', async () => {
    const input = validate(createRecommendationSchema, {
      diseaseId: 1,
      title: 'Crop Rotation',
      recommendationText: 'Rotate with a non-host crop.',
      titleCeb: 'Puli-puli sa Tanom',
      recommendationTextCeb: 'Puli-puli sa tanom nga dili daruhon sa sakit.',
      controlLevel: 'cultural',
    });
    const created = await recommendationService.createRecommendation(input, 7);

    assert.equal(created.titleCeb, 'Puli-puli sa Tanom');
    assert.equal(created.recommendationTextCeb, 'Puli-puli sa tanom nga dili daruhon sa sakit.');
    assert.equal(created.controlLevel, 'cultural');
  });
});

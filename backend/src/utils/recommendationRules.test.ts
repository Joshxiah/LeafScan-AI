/**
 * Content rules for treatments, enforced on the server so they hold
 * whoever calls the API: no pesticide brand names, in English or in
 * Cebuano, and the same five control levels for both languages.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';

import { findBrandName } from './brandNames';
import { buildRecommendationAssignments } from './recommendationUpdate';
import {
  validate,
  createRecommendationSchema,
  updateRecommendationSchema,
  BRAND_NAME_NOT_ALLOWED,
} from './validation';
import { ApiError } from './ApiError';

describe('findBrandName', () => {
  test('finds a brand, any case, inside a sentence', () => {
    assert.equal(findBrandName('Spray Amistar 250 SC every 10 days'), 'Amistar');
    assert.equal(findBrandName('gamita ang DITHANE sa buntag'), 'DITHANE');
  });

  test('active ingredients and ordinary words pass', () => {
    assert.equal(findBrandName('Apply azoxystrobin or mancozeb as the label says.'), null);
    assert.equal(findBrandName('Match the variety to the season; score the field weekly.'), null);
    assert.equal(findBrandName('Ipa-spray ang chlorothalonil sa buntag.'), null);
  });

  test('a brand inside a longer word is not a match', () => {
    assert.equal(findBrandName('Dithanes'), null);
    assert.equal(findBrandName(''), null);
    assert.equal(findBrandName(null), null);
  });
});

describe('brand names are rejected in BOTH languages', () => {
  const base = { diseaseId: 1, title: 'Fungicide', recommendationText: 'Use azoxystrobin.' };

  test('English text', () => {
    assert.throws(
      () => validate(createRecommendationSchema, { ...base, recommendationText: 'Use Amistar.' }),
      (error: unknown) =>
        error instanceof ApiError &&
        error.code === BRAND_NAME_NOT_ALLOWED &&
        /Amistar/.test(error.message) &&
        /recommendation text/.test(error.message)
    );
  });

  test('Cebuano text', () => {
    assert.throws(
      () => validate(createRecommendationSchema, { ...base, titleCeb: 'Pag-spray og Nativo' }),
      (error: unknown) =>
        error instanceof ApiError &&
        error.code === BRAND_NAME_NOT_ALLOWED &&
        /Cebuano title/.test(error.message)
    );
    assert.throws(
      () => validate(updateRecommendationSchema, { applicationMethodCeb: 'Gamita ang Daconil' }),
      ApiError
    );
  });

  test('clean text in both languages is accepted', () => {
    const input = validate(createRecommendationSchema, {
      ...base,
      titleCeb: 'Pag-spray og Fungicide',
      recommendationTextCeb: 'Gamita ang azoxystrobin.',
    });
    assert.equal(input.titleCeb, 'Pag-spray og Fungicide');
  });
});

describe('one shared control level', () => {
  test('both Level 5 (planning) and the other levels are accepted, anything else is not', () => {
    for (const controlLevel of ['prevention', 'cultural', 'monitoring', 'chemical', 'planning']) {
      validate(updateRecommendationSchema, { controlLevel });
    }
    assert.throws(() => validate(updateRecommendationSchema, { controlLevel: 'level6' }), ApiError);
  });

  test('there is no per-language level field', () => {
    const assignments = buildRecommendationAssignments(
      validate(updateRecommendationSchema, { controlLevel: 'planning', titleCeb: 'Plano' })
    );
    assert.deepEqual(
      assignments.map((a) => a.column).sort(),
      ['control_level', 'title_ceb']
    );
  });
});

describe('buildRecommendationAssignments', () => {
  test('English-only input writes no Cebuano column', () => {
    const columns = buildRecommendationAssignments(
      validate(updateRecommendationSchema, {
        title: 'New title',
        recommendationText: 'New text',
        applicationMethod: '',
        preventiveMeasures: 'Rotate crops.',
      })
    ).map((a) => a.column);

    assert.deepEqual(columns, [
      'title',
      'recommendation_text',
      'application_method',
      'preventive_measures',
    ]);
  });

  test('Cebuano-only input writes no English column, and empty becomes NULL', () => {
    const assignments = buildRecommendationAssignments(
      validate(updateRecommendationSchema, { titleCeb: 'Bag-ong titulo', preventiveMeasuresCeb: '' })
    );

    assert.deepEqual(assignments, [
      { column: 'title_ceb', value: 'Bag-ong titulo' },
      { column: 'preventive_measures_ceb', value: null },
    ]);
  });

  test('an empty request writes nothing', () => {
    assert.deepEqual(buildRecommendationAssignments({}), []);
  });
});

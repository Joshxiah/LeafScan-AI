/**
 * Disease reference data for the app's Disease Library.
 *
 * Reads the four seeded classes from the `diseases` table and
 * attaches any expert-verified treatment recommendations the CAO
 * has published.
 *
 * The mobile app is bilingual (English / Cebuano). Every
 * translatable text column has a parallel `*_ceb` column (see
 * database/add_disease_translations.sql); when lang = 'ceb' the
 * query returns the Cebuano value, falling back to English wherever
 * a translation has not been filled in yet. `scientific_name` is a
 * Latin binomial and is never translated, and the disease name
 * (`display_name`) is kept in English in both languages.
 */

import { RowDataPacket } from 'mysql2';
import { pool } from '../config/database';
import { ApiError } from '../utils/ApiError';
import { UpdateDiseaseInput } from '../utils/validation';

export type RiskLevel = 'none' | 'low' | 'moderate' | 'high';
export type DiseaseLang = 'en' | 'ceb';

/**
 * IPM ladder, mildest first: prevention -> cultural -> monitoring -> chemical,
 * then level 5 "planning" (long-term: crop insurance, rotation crops).
 */
export type ControlLevel = 'prevention' | 'cultural' | 'monitoring' | 'chemical' | 'planning';

export interface TreatmentRecommendation {
  id: number;
  title: string;
  recommendationText: string;
  applicationMethod: string | null;
  preventiveMeasures: string | null;
  /** null for advice that is not a control step (monitoring, resistant varieties). */
  controlLevel: ControlLevel | null;
}

export interface DiseaseInfo {
  id: number;
  classLabel: string;
  displayName: string;
  scientificName: string | null;
  description: string | null;
  symptoms: string | null;
  defaultRiskLevel: RiskLevel;
  isHealthy: boolean;
  treatments: TreatmentRecommendation[];
}

interface DiseaseRow extends RowDataPacket {
  id: number;
  class_label: string;
  display_name: string;
  scientific_name: string | null;
  description: string | null;
  symptoms: string | null;
  default_risk_level: RiskLevel;
  is_healthy: number;
}

interface TreatmentRow extends RowDataPacket {
  id: number;
  disease_id: number;
  title: string;
  recommendation_text: string;
  application_method: string | null;
  preventive_measures: string | null;
  control_level: ControlLevel | null;
}

/**
 * Returns every disease class, healthy included, ordered with the
 * real diseases first and "Healthy Corn Leaf" last.
 */
export async function listDiseases(lang: DiseaseLang = 'en'): Promise<DiseaseInfo[]> {
  const ceb = lang === 'ceb';

  // COALESCE(<ceb col>, <en col>) so a missing translation degrades
  // to English rather than to NULL. The English form is a plain
  // column reference, so both branches type identically.
  // The disease NAME stays English in both languages ("Southern Rust",
  // not "Habagatang Taya"): that is what agriculture offices and seed
  // dealers call them, so a farmer can match the app to what they hear.
  // The description, symptoms and treatments are what get translated.
  // (display_name_ceb is still in the table but is no longer read.)
  const displayName = 'display_name';
  const description = ceb ? 'COALESCE(description_ceb, description)' : 'description';
  const symptoms = ceb ? 'COALESCE(symptoms_ceb, symptoms)' : 'symptoms';

  const trTitle = ceb ? 'COALESCE(title_ceb, title)' : 'title';
  const trText = ceb ? 'COALESCE(recommendation_text_ceb, recommendation_text)' : 'recommendation_text';
  const trMethod = ceb ? 'COALESCE(application_method_ceb, application_method)' : 'application_method';
  const trPrevent = ceb ? 'COALESCE(preventive_measures_ceb, preventive_measures)' : 'preventive_measures';

  const [diseaseRows, treatmentRows] = await Promise.all([
    pool.query<DiseaseRow[]>(
      `SELECT id, class_label,
              ${displayName} AS display_name,
              scientific_name,
              ${description}  AS description,
              ${symptoms}     AS symptoms,
              default_risk_level, is_healthy
       FROM diseases
       ORDER BY is_healthy ASC, display_name ASC`
    ),
    pool.query<TreatmentRow[]>(
      `SELECT id, disease_id,
              ${trTitle}   AS title,
              ${trText}    AS recommendation_text,
              ${trMethod}  AS application_method,
              ${trPrevent} AS preventive_measures,
              control_level
       FROM treatment_recommendations
       WHERE is_active = 1
       ORDER BY FIELD(control_level, 'prevention', 'cultural', 'monitoring', 'chemical', 'planning') = 0,
                FIELD(control_level, 'prevention', 'cultural', 'monitoring', 'chemical', 'planning'),
                id ASC`
    ),
  ]);

  const treatmentsByDisease = new Map<number, TreatmentRecommendation[]>();
  for (const row of treatmentRows[0]) {
    const list = treatmentsByDisease.get(row.disease_id) ?? [];
    list.push({
      id: row.id,
      title: row.title,
      recommendationText: row.recommendation_text,
      applicationMethod: row.application_method,
      preventiveMeasures: row.preventive_measures,
      controlLevel: row.control_level,
    });
    treatmentsByDisease.set(row.disease_id, list);
  }

  return diseaseRows[0].map((row) => ({
    id: row.id,
    classLabel: row.class_label,
    displayName: row.display_name,
    scientificName: row.scientific_name,
    description: row.description,
    symptoms: row.symptoms,
    defaultRiskLevel: row.default_risk_level,
    isHealthy: row.is_healthy === 1,
    treatments: treatmentsByDisease.get(row.id) ?? [],
  }));
}

/**
 * CAO admin only. Edits one disease's English reference content and
 * default risk level. The four classes are fixed (they mirror the
 * model's outputs) so there is no create or delete - and
 * `class_label` / `is_healthy` are never touched here.
 */
export async function updateDisease(
  id: number,
  input: UpdateDiseaseInput
): Promise<DiseaseInfo> {
  const [existing] = await pool.query<RowDataPacket[]>(
    'SELECT id FROM diseases WHERE id = ? LIMIT 1',
    [id]
  );
  if (existing.length === 0) {
    throw ApiError.notFound('Disease not found');
  }

  const sets: string[] = [];
  const params: (string | null)[] = [];
  if (input.displayName !== undefined) {
    // The name is shown in English in both languages (display_name_ceb
    // is no longer read), so there is no Cebuano copy to invalidate.
    sets.push('display_name = ?');
    params.push(input.displayName);
  }
  if (input.scientificName !== undefined) {
    sets.push('scientific_name = ?');
    params.push(input.scientificName || null);
  }
  if (input.description !== undefined) {
    // The edit is English-only. Drop the Cebuano text when the English
    // changes, so the mobile app (which prefers *_ceb) falls back to the
    // new English instead of showing the stale translation.
    sets.push('description_ceb = IF(NOT (description <=> ?), NULL, description_ceb)');
    params.push(input.description || null);
    sets.push('description = ?');
    params.push(input.description || null);
  }
  if (input.symptoms !== undefined) {
    // The edit is English-only. Drop the Cebuano text when the English
    // changes, so the mobile app (which prefers *_ceb) falls back to the
    // new English instead of showing the stale translation.
    sets.push('symptoms_ceb = IF(NOT (symptoms <=> ?), NULL, symptoms_ceb)');
    params.push(input.symptoms || null);
    sets.push('symptoms = ?');
    params.push(input.symptoms || null);
  }
  if (input.defaultRiskLevel !== undefined) {
    sets.push('default_risk_level = ?');
    params.push(input.defaultRiskLevel);
  }

  if (sets.length > 0) {
    await pool.query(`UPDATE diseases SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
  }

  const updated = (await listDiseases('en')).find((disease) => disease.id === id);
  if (!updated) {
    throw ApiError.notFound('Disease not found');
  }
  return updated;
}

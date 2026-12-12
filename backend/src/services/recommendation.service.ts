/**
 * Treatment recommendations, write side, for the CAO admin platform.
 *
 * The mobile Disease Library reads these through GET /api/diseases
 * (active ones only). This module lets the CAO manage them from the
 * admin Recommendations page: list every one (active or not), add,
 * edit, or remove. `created_by` records which admin wrote it.
 *
 * One recommendation is one row holding BOTH languages: the English
 * columns and their Cebuano twins (*_ceb, see
 * database/add_disease_translations.sql). The admin list returns both,
 * and the mobile app picks one through GET /api/diseases?lang=. Saving
 * one language never changes the other - see utils/recommendationUpdate.ts.
 */

import { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../config/database';
import { ApiError } from '../utils/ApiError';
import { buildRecommendationAssignments } from '../utils/recommendationUpdate';
import {
  CreateRecommendationInput,
  UpdateRecommendationInput,
} from '../utils/validation';

export type ControlLevel = 'prevention' | 'cultural' | 'monitoring' | 'chemical' | 'planning';

export interface RecommendationSummary {
  id: number;
  diseaseId: number;
  diseaseName: string;
  classLabel: string;
  title: string;
  recommendationText: string;
  applicationMethod: string | null;
  preventiveMeasures: string | null;
  /** Cebuano twins of the four fields above; null = not translated yet. */
  titleCeb: string | null;
  recommendationTextCeb: string | null;
  applicationMethodCeb: string | null;
  preventiveMeasuresCeb: string | null;
  controlLevel: ControlLevel | null;
  isActive: boolean;
  createdAt: Date;
}

interface RecommendationRow extends RowDataPacket {
  id: number;
  disease_id: number;
  disease_name: string;
  class_label: string;
  title: string;
  recommendation_text: string;
  application_method: string | null;
  preventive_measures: string | null;
  title_ceb: string | null;
  recommendation_text_ceb: string | null;
  application_method_ceb: string | null;
  preventive_measures_ceb: string | null;
  control_level: ControlLevel | null;
  is_active: number;
  created_at: Date;
}

function toSummary(row: RecommendationRow): RecommendationSummary {
  return {
    id: row.id,
    diseaseId: row.disease_id,
    diseaseName: row.disease_name,
    classLabel: row.class_label,
    title: row.title,
    recommendationText: row.recommendation_text,
    applicationMethod: row.application_method,
    preventiveMeasures: row.preventive_measures,
    titleCeb: row.title_ceb,
    recommendationTextCeb: row.recommendation_text_ceb,
    applicationMethodCeb: row.application_method_ceb,
    preventiveMeasuresCeb: row.preventive_measures_ceb,
    controlLevel: row.control_level,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
  };
}

const SELECT_RECOMMENDATION = `
  SELECT
    tr.id, tr.disease_id,
    dis.display_name AS disease_name,
    dis.class_label,
    tr.title, tr.recommendation_text, tr.application_method,
    tr.preventive_measures,
    tr.title_ceb, tr.recommendation_text_ceb, tr.application_method_ceb,
    tr.preventive_measures_ceb,
    tr.control_level, tr.is_active, tr.created_at
  FROM treatment_recommendations tr
  JOIN diseases dis ON dis.id = tr.disease_id
`;

async function getById(id: number): Promise<RecommendationSummary> {
  const [rows] = await pool.query<RecommendationRow[]>(
    `${SELECT_RECOMMENDATION} WHERE tr.id = ? LIMIT 1`,
    [id]
  );
  if (!rows[0]) {
    throw ApiError.notFound('Recommendation not found');
  }
  return toSummary(rows[0]);
}

/** CAO admin only. Every recommendation, active or not, disease first. */
export async function listRecommendations(): Promise<RecommendationSummary[]> {
  const [rows] = await pool.query<RecommendationRow[]>(
    `${SELECT_RECOMMENDATION}
     ORDER BY dis.is_healthy ASC, dis.display_name ASC, tr.id ASC`
  );
  return rows.map(toSummary);
}

/** CAO admin only. */
export async function createRecommendation(
  input: CreateRecommendationInput,
  createdBy: number
): Promise<RecommendationSummary> {
  const [disease] = await pool.query<RowDataPacket[]>(
    'SELECT id FROM diseases WHERE id = ? LIMIT 1',
    [input.diseaseId]
  );
  if (disease.length === 0) {
    throw ApiError.badRequest('That disease does not exist', 'DISEASE_NOT_FOUND');
  }

  const [result] = await pool.query<ResultSetHeader>(
    `INSERT INTO treatment_recommendations
       (disease_id, title, recommendation_text, application_method,
        preventive_measures, title_ceb, recommendation_text_ceb,
        application_method_ceb, preventive_measures_ceb,
        control_level, created_by, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.diseaseId,
      input.title,
      input.recommendationText,
      input.applicationMethod || null,
      input.preventiveMeasures || null,
      input.titleCeb || null,
      input.recommendationTextCeb || null,
      input.applicationMethodCeb || null,
      input.preventiveMeasuresCeb || null,
      input.controlLevel ?? null,
      createdBy,
      input.isActive === false ? 0 : 1,
    ]
  );

  return getById(result.insertId);
}

/** CAO admin only. */
export async function updateRecommendation(
  id: number,
  input: UpdateRecommendationInput
): Promise<RecommendationSummary> {
  const [existing] = await pool.query<RowDataPacket[]>(
    'SELECT id FROM treatment_recommendations WHERE id = ? LIMIT 1',
    [id]
  );
  if (existing.length === 0) {
    throw ApiError.notFound('Recommendation not found');
  }

  // Only the columns this request names are written. English and
  // Cebuano are independent: nothing here clears the other language.
  const assignments = buildRecommendationAssignments(input);
  const sets = assignments.map((a) => `${a.column} = ?`);
  const params = assignments.map((a) => a.value);

  if (sets.length > 0) {
    await pool.query(
      `UPDATE treatment_recommendations SET ${sets.join(', ')} WHERE id = ?`,
      [...params, id]
    );
  }

  return getById(id);
}

/** CAO admin only. */
export async function deleteRecommendation(id: number): Promise<void> {
  const [result] = await pool.query<ResultSetHeader>(
    'DELETE FROM treatment_recommendations WHERE id = ?',
    [id]
  );
  if (result.affectedRows === 0) {
    throw ApiError.notFound('Recommendation not found');
  }
}

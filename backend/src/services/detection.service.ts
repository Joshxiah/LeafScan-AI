  /**
   * Leaf-scan detections for the CAO admin platform.
   *
   * `detections` is the permanent record of every scan a farmer has
   * run. The server writes here through createDetection() right after
   * its own AI model classifies the photo (POST /api/detections/scan);
   * a client can never supply the verdict. The admin Detections page, the
   * dashboard tiles and a farmer's "view this farmer's scans"
   * drill-down all read it through listDetections().
   */

  import { ResultSetHeader, RowDataPacket } from 'mysql2';
  import { pool } from '../config/database';
  import { ApiError } from '../utils/ApiError';
  import { ReviewDetectionInput } from '../utils/validation';
  import { readModelLabels } from './modelLabels';

  /** A scan result the server has produced itself - never client-supplied. */
  export interface NewDetection {
    /** Relative "uploads/xxx.jpg" from POST /api/uploads. */
    imagePath: string;
    /** A diseases.class_label, from the AI model. */
    predictedClass: string;
    /** 0-100, from the AI model. */
    confidenceScore: number;
    /** ISO time the leaf was scanned; defaults to now. */
    detectedAt?: string;
  }

  export type RiskLevel = 'none' | 'low' | 'moderate' | 'high';
  export type DetectionResult = 'healthy' | 'diseased';
  export type ReviewStatus = 'unreviewed' | 'confirmed' | 'corrected';

  export interface DetectionSummary {
    id: number;
    farmerId: number;
    farmerName: string;
    barangay: string | null;
    diseaseName: string | null;
    predictedClass: string;
    confidenceScore: number;
    confidenceLevel: string;
    riskLevel: string;
    isHealthy: boolean;
    imagePath: string;
    detectedAt: Date;
    /** CAO review layer - never overwrites the AI fields above. */
    reviewStatus: ReviewStatus;
    correctedClass: string | null;
    correctedDiseaseName: string | null;
    reviewNote: string | null;
    reviewedByName: string | null;
    reviewedAt: Date | null;
  }

  interface DetectionRow extends RowDataPacket {
    id: number;
    user_id: number;
    farmer_name: string;
    barangay: string | null;
    disease_name: string | null;
    is_healthy: number | null;
    predicted_class: string;
    confidence_score: number;
    confidence_level: string;
    risk_level: string;
    image_path: string;
    detected_at: Date;
    review_status: ReviewStatus;
    corrected_class: string | null;
    corrected_disease_name: string | null;
    review_note: string | null;
    reviewed_by_name: string | null;
    reviewed_at: Date | null;
  }

  function toSummary(row: DetectionRow): DetectionSummary {
    return {
      id: row.id,
      farmerId: row.user_id,
      farmerName: row.farmer_name,
      barangay: row.barangay,
      diseaseName: row.disease_name,
      predictedClass: row.predicted_class,
      confidenceScore: Number(row.confidence_score),
      confidenceLevel: row.confidence_level,
      riskLevel: row.risk_level,
      isHealthy: row.is_healthy === 1,
      imagePath: row.image_path,
      detectedAt: row.detected_at,
      reviewStatus: row.review_status,
      correctedClass: row.corrected_class,
      correctedDiseaseName: row.corrected_disease_name,
      reviewNote: row.review_note,
      reviewedByName: row.reviewed_by_name,
      reviewedAt: row.reviewed_at,
    };
  }

  const SELECT_DETECTION = `
    SELECT
      d.id, d.user_id,
      u.full_name AS farmer_name,
      COALESCE(f.barangay, f.address) AS barangay,
      dis.display_name AS disease_name,
      dis.is_healthy,
      d.predicted_class, d.confidence_score, d.confidence_level,
      d.risk_level, d.image_path, d.detected_at,
      d.review_status, d.corrected_class, d.review_note, d.reviewed_at,
      cdis.display_name AS corrected_disease_name,
      rv.full_name AS reviewed_by_name
    FROM detections d
    JOIN users u ON u.id = d.user_id
    LEFT JOIN diseases dis ON dis.id = d.disease_id
    LEFT JOIN diseases cdis ON cdis.class_label = d.corrected_class
    LEFT JOIN users rv ON rv.id = d.reviewed_by
    LEFT JOIN farmers f ON f.user_id = u.id
  `;

  export interface ListDetectionsOptions {
    farmerId?: number;
    riskLevel?: RiskLevel;
    /** 'healthy' -> only healthy-leaf scans; 'diseased' -> everything else. */
    result?: DetectionResult;
    search?: string;
    barangay?: string;
    /** Exact class label, e.g. 'southern_rust'. */
    disease?: string;
    /** Only scans with this CAO review status (the "left out of Download Photos" link uses 'unreviewed'). */
    reviewStatus?: ReviewStatus;
    /** Only scans whose confidence is strictly below this (0-100). */
    confidenceBelow?: number;
    /** Inclusive scan-date range, 'YYYY-MM-DD'. */
    from?: string;
    to?: string;
    page: number;
    pageSize: number;
  }

  export interface ListDetectionsResult {
    detections: DetectionSummary[];
    total: number;
    /** Healthy / diseased split of every scan matching the filters (ignoring `result`). */
    healthyTotal: number;
    diseasedTotal: number;
    page: number;
    pageSize: number;
  }

  /** CAO admin only. Newest scan first, optionally filtered. */
  export async function listDetections(
    options: ListDetectionsOptions
  ): Promise<ListDetectionsResult> {
    const {
      farmerId,
      riskLevel,
      result,
      search,
      barangay,
      disease,
      reviewStatus,
      confidenceBelow,
      from,
      to,
      page,
      pageSize,
    } = options;
    const offset = (page - 1) * pageSize;

    const conditions: string[] = [];
    const params: (string | number)[] = [];
    if (farmerId) {
      conditions.push('d.user_id = ?');
      params.push(farmerId);
    }
    if (riskLevel) {
      conditions.push('d.risk_level = ?');
      params.push(riskLevel);
    }
    if (disease) {
      conditions.push('d.predicted_class = ?');
      params.push(disease);
    }
    if (reviewStatus) {
      conditions.push('d.review_status = ?');
      params.push(reviewStatus);
    }
    if (confidenceBelow !== undefined) {
      conditions.push('d.confidence_score < ?');
      params.push(confidenceBelow);
    }
    if (from) {
      conditions.push('DATE(d.detected_at) >= ?');
      params.push(from);
    }
    if (to) {
      conditions.push('DATE(d.detected_at) <= ?');
      params.push(to);
    }
    if (search) {
      conditions.push(
        '(u.full_name LIKE ? OR dis.display_name LIKE ? OR d.predicted_class LIKE ?)'
      );
      const like = `%${search}%`;
      params.push(like, like, like);
    }
    if (barangay) {
      conditions.push('COALESCE(f.barangay, f.address) = ?');
      params.push(barangay);
    }
    // Everything above also feeds the healthy / diseased counters;
    // `result` narrows the list itself but not those counters.
    const countWhere = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    if (result === 'healthy') {
      conditions.push('dis.is_healthy = 1');
    }
    if (result === 'diseased') {
      conditions.push('(dis.is_healthy = 0 OR dis.is_healthy IS NULL)');
    }
    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const [rows] = await pool.query<DetectionRow[]>(
      `${SELECT_DETECTION} ${whereClause}
      ORDER BY d.detected_at DESC
      LIMIT ? OFFSET ?`,
      [...params, pageSize, offset]
    );

    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total
      FROM detections d
      JOIN users u ON u.id = d.user_id
      LEFT JOIN diseases dis ON dis.id = d.disease_id
      LEFT JOIN farmers f ON f.user_id = u.id
      ${whereClause}`,
      params
    );

    const [splitRows] = await pool.query<RowDataPacket[]>(
      `SELECT COALESCE(SUM(dis.is_healthy = 1), 0) AS healthy, COUNT(*) AS total
      FROM detections d
      JOIN users u ON u.id = d.user_id
      LEFT JOIN diseases dis ON dis.id = d.disease_id
      LEFT JOIN farmers f ON f.user_id = u.id
      ${countWhere}`,
      params
    );
    const healthyTotal = Number(splitRows[0].healthy);

    return {
      detections: rows.map(toSummary),
      total: Number(countRows[0].total),
      healthyTotal,
      diseasedTotal: Number(splitRows[0].total) - healthyTotal,
      page,
      pageSize,
    };
  }

  /** Maps a raw model score to the stored band - matches the seed script. */
  function confidenceLevelFor(score: number): 'low' | 'moderate' | 'high' {
    if (score >= 70) return 'high';
    if (score >= 40) return 'moderate';
    return 'low';
  }

  /**
   * The write side of `detections`: called with the AI model's verdict. `disease_id` and `risk_level` are resolved from the
   * `diseases` row for the predicted class, so a scan lines up with
   * the live Disease Library. The AI fields are stored exactly as
   * sent - the CAO review layer never edits them.
   */
  export async function createDetection(
    userId: number,
    input: NewDetection
  ): Promise<DetectionSummary> {
    const [diseaseRows] = await pool.query<RowDataPacket[]>(
      'SELECT id, default_risk_level, is_healthy FROM diseases WHERE class_label = ? LIMIT 1',
      [input.predictedClass]
    );
    const disease = diseaseRows[0];
    if (!disease) {
      throw ApiError.badRequest('Unknown predicted class', 'DISEASE_NOT_FOUND');
    }

    const isHealthy = disease.is_healthy === 1;
    const riskLevel: RiskLevel = isHealthy
      ? 'none'
      : (disease.default_risk_level as RiskLevel);

    // A scan queued offline carries its real scan time. The DB session
    // is UTC (see config/database.ts), so a UTC wall-clock string is
    // stored as-is. Never accept a time in the future.
    const requested = input.detectedAt ? new Date(input.detectedAt) : null;
    const scannedAt =
      requested && requested.getTime() <= Date.now()
        ? requested.toISOString().slice(0, 19).replace('T', ' ')
        : null;

    // detections.model_version comes from the labels.json that ships with the
    // model (e.g. "mobilenetv2-5class"), so it cannot drift from the deployed
    // model. If that file cannot be read the scan is still saved, with NULL
    // (unknown) rather than a made-up value.
    const modelVersion = (await readModelLabels())?.modelVersion ?? null;

    const [result] = await pool.query<ResultSetHeader>(
      `INSERT INTO detections
        (user_id, disease_id, image_path, predicted_class,
          confidence_score, confidence_level, risk_level, model_version, detected_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, UTC_TIMESTAMP()))`,
      [
        userId,
        disease.id,
        input.imagePath,
        input.predictedClass,
        input.confidenceScore,
        confidenceLevelFor(input.confidenceScore),
        riskLevel,
        modelVersion,
        scannedAt,
      ]
    );

    return getDetectionById(result.insertId);
  }

  /**
   * True when any record already points at this uploaded photo: a scan, a
   * report snapshot, or a farmer / agriculturist profile photo. Everyone
   * shares the one uploads folder, so this is checked before a photo is
   * deleted. Matches on the unique file name (the stored value may or may not
   * carry the "uploads/" prefix); at worst an extra match keeps a file.
   */
  export async function isUploadReferenced(imagePath: string): Promise<boolean> {
    const fileName = imagePath.slice(imagePath.lastIndexOf('/') + 1);
    const like = `%${fileName}`;

    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT 1 AS used FROM detections WHERE image_path LIKE ?
        UNION ALL SELECT 1 FROM report_images WHERE image_path LIKE ?
        UNION ALL SELECT 1 FROM users WHERE avatar_path LIKE ?
        UNION ALL SELECT 1 FROM agriculturists WHERE avatar_path LIKE ?
        LIMIT 1`,
      [like, like, like, like]
    );
    return rows.length > 0;
  }

  /** CAO admin only. One detection with its review layer. */
  export async function getDetectionById(id: number): Promise<DetectionSummary> {
    const [rows] = await pool.query<DetectionRow[]>(
      `${SELECT_DETECTION} WHERE d.id = ? LIMIT 1`,
      [id]
    );
    if (!rows[0]) {
      throw ApiError.notFound('Detection not found');
    }
    return toSummary(rows[0]);
  }

  /**
   * CAO admin only. Records an agronomist's verdict on a scan WITHOUT
   * touching the model's output. 'confirmed' endorses the AI result;
   * 'corrected' overrides it with `correctedClass` (a diseases.class_label)
   * for reporting, while predicted_class / disease_id / risk_level stay
   * exactly as the model left them.
   */
  export async function reviewDetection(
    id: number,
    adminId: number,
    input: ReviewDetectionInput
  ): Promise<DetectionSummary> {
    const [existing] = await pool.query<RowDataPacket[]>(
      'SELECT id FROM detections WHERE id = ? LIMIT 1',
      [id]
    );
    if (existing.length === 0) {
      throw ApiError.notFound('Detection not found');
    }

    let correctedClass: string | null = null;
    if (input.status === 'corrected') {
      const cls = input.correctedClass?.trim();
      if (!cls) {
        throw ApiError.badRequest(
          'Pick the disease this scan should be, or choose Confirm instead.'
        );
      }
      const [clsRows] = await pool.query<RowDataPacket[]>(
        'SELECT id FROM diseases WHERE class_label = ? LIMIT 1',
        [cls]
      );
      if (clsRows.length === 0) {
        throw ApiError.badRequest('That disease class does not exist', 'DISEASE_NOT_FOUND');
      }
      correctedClass = cls;
    }

    const note = input.note?.trim() ? input.note.trim() : null;
    const isReviewed = input.status !== 'unreviewed';

    await pool.query<ResultSetHeader>(
      `UPDATE detections
        SET review_status = ?, corrected_class = ?, review_note = ?,
            reviewed_by = ?, reviewed_at = ?
      WHERE id = ?`,
      [input.status, correctedClass, note, isReviewed ? adminId : null, isReviewed ? new Date() : null, id]
    );

    return getDetectionById(id);
  }

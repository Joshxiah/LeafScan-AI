/**
 * Outbreak reports from farmers to the CAO.
 *
 * A report is a farmer's own snapshot of their recent scans - the
 * same numbers the mobile app's Report screen shows them - plus an
 * estimated affected area, free-text remarks, and the farmer's own
 * scan photos. The CAO reviews these from the admin platform's
 * Reports page and walks each one through a field-assessment
 * lifecycle, with the farmer notified at every step.
 */

import { ResultSetHeader, RowDataPacket } from 'mysql2';
import { pool } from '../config/database';
import { ApiError } from '../utils/ApiError';
import { CreateReportInput } from '../utils/validation';
import { formatLongDate, manilaToday } from '../utils/manilaDate';
import { clearsAssignment, FINISHED_VISIT_STATUSES, isVisitFinished } from '../utils/reportAssignment';
import { findClash, formatClock, formatVisitSpan, isVisitTimePast, VISIT_MINUTES } from '../utils/visitSlots';
import * as notificationService from './notification.service';

export type ReportStatus =
  | 'pending'
  | 'under_review'
  | 'verified'
  | 'agriculturist_required'
  | 'agriculturist_assigned'
  | 'field_assessment_completed'
  | 'resolved';

/** Statuses an admin is allowed to set (everything except the initial 'pending'). */
export type AdminSettableStatus = Exclude<ReportStatus, 'pending'>;

/** Human-readable label per status, shared with the farmer's notification text. */
export const STATUS_LABEL: Record<ReportStatus, string> = {
  pending: 'Submitted',
  under_review: 'Under Review',
  verified: 'Verified',
  agriculturist_required: 'Agriculturist Visit Required',
  agriculturist_assigned: 'Agriculturist Assigned',
  field_assessment_completed: 'Field Assessment Completed',
  resolved: 'Resolved',
};

export interface DiseaseBreakdownItem {
  classLabel: string;
  displayName: string;
  count: number;
}

export interface ReportImage {
  id: number;
  classLabel: string | null;
  displayName: string | null;
  imagePath: string;
  confidenceScore: number | null;
  riskLevel: 'none' | 'low' | 'moderate' | 'high' | null;
}

export interface ReportSummary {
  id: number;
  farmerId: number;
  farmerName: string;
  farmerPhone: string | null;
  barangay: string | null;
  municipality: string | null;
  totalScans: number;
  affectedScans: number;
  healthyScans: number;
  estimatedAreaHectares: number | null;
  status: ReportStatus;
  isRead: boolean;
  imageCount: number;
  createdAt: Date;
}

export interface ReportDetail extends ReportSummary {
  diseaseBreakdown: DiseaseBreakdownItem[];
  images: ReportImage[];
  remarks: string | null;
  caoMessage: string | null;
  assignedAgriculturistId: number | null;
  assignedAgriculturist: string | null;
  /** Day of the agriculturist's visit, 'YYYY-MM-DD' (Manila calendar day); null = none set. */
  assignedDate: string | null;
  /** Time of day of the visit, 'HH:MM' (24-hour, Manila wall clock); null = no set time. */
  assignedTime: string | null;
  /** The admin who made the current assignment. */
  assignedByName: string | null;
  reviewedByName: string | null;
  reviewedAt: Date | null;
}

interface ReportRow extends RowDataPacket {
  id: number;
  farmer_id: number;
  farmer_name: string;
  farmer_phone: string | null;
  barangay: string | null;
  municipality: string | null;
  total_scans: number;
  affected_scans: number;
  healthy_scans: number;
  disease_breakdown: string | null;
  estimated_area_hectares: number | null;
  remarks: string | null;
  status: ReportStatus;
  is_read: number;
  cao_message: string | null;
  assigned_agriculturist_id: number | null;
  assigned_agriculturist: string | null;
  assigned_date: string | null;
  assigned_time: string | null;
  assigned_by_name: string | null;
  reviewed_by_name: string | null;
  reviewed_at: Date | null;
  image_count: number;
  created_at: Date;
}

interface ReportImageRow extends RowDataPacket {
  id: number;
  report_id: number;
  class_label: string | null;
  display_name: string | null;
  image_path: string;
  confidence_score: number | null;
  risk_level: 'none' | 'low' | 'moderate' | 'high' | null;
}

function toSummary(row: ReportRow): ReportSummary {
  return {
    id: row.id,
    farmerId: row.farmer_id,
    farmerName: row.farmer_name,
    farmerPhone: row.farmer_phone,
    barangay: row.barangay,
    municipality: row.municipality,
    totalScans: row.total_scans,
    affectedScans: row.affected_scans,
    healthyScans: row.healthy_scans,
    estimatedAreaHectares:
      row.estimated_area_hectares === null ? null : Number(row.estimated_area_hectares),
    status: row.status,
    isRead: row.is_read === 1,
    imageCount: Number(row.image_count ?? 0),
    createdAt: row.created_at,
  };
}

function toImage(row: ReportImageRow): ReportImage {
  return {
    id: row.id,
    classLabel: row.class_label,
    displayName: row.display_name,
    imagePath: row.image_path,
    confidenceScore: row.confidence_score === null ? null : Number(row.confidence_score),
    riskLevel: row.risk_level,
  };
}

/**
 * Reads a JSON column. Older MariaDB (XAMPP) returns JSON columns as
 * text, while newer MariaDB (the production server) returns them
 * already parsed - so accept both.
 */
function parseJsonColumn<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'string') return JSON.parse(value) as T;
  return value as T;
}

function toDetail(row: ReportRow, images: ReportImageRow[]): ReportDetail {
  return {
    ...toSummary(row),
    diseaseBreakdown: parseJsonColumn<ReportDetail['diseaseBreakdown']>(row.disease_breakdown, []),    images: images.map(toImage),
    remarks: row.remarks,
    caoMessage: row.cao_message,
    assignedAgriculturistId:
      row.assigned_agriculturist_id === null ? null : Number(row.assigned_agriculturist_id),
    assignedAgriculturist: row.assigned_agriculturist,
    assignedDate: row.assigned_date,
    assignedTime: row.assigned_time,
    assignedByName: row.assigned_by_name,
    reviewedByName: row.reviewed_by_name,
    reviewedAt: row.reviewed_at,
  };
}

const SELECT_REPORT = `
  SELECT
    r.id, r.farmer_id,
    u.full_name        AS farmer_name,
    u.phone_number     AS farmer_phone,
    r.barangay, r.municipality,
    r.total_scans, r.affected_scans, r.healthy_scans,
    r.disease_breakdown, r.estimated_area_hectares, r.remarks,
    r.status, r.is_read, r.cao_message,
    r.assigned_agriculturist_id,
    COALESCE(ag.full_name, r.assigned_agriculturist) AS assigned_agriculturist,
    DATE_FORMAT(r.assigned_date, '%Y-%m-%d') AS assigned_date,
    TIME_FORMAT(r.assigned_time, '%H:%i') AS assigned_time,
    assigner.full_name AS assigned_by_name,
    reviewer.full_name AS reviewed_by_name,
    r.reviewed_at, r.created_at,
    (SELECT COUNT(*) FROM report_images ri WHERE ri.report_id = r.id) AS image_count
  FROM reports r
  JOIN users u ON u.id = r.farmer_id
  LEFT JOIN users reviewer ON reviewer.id = r.reviewed_by
  LEFT JOIN users assigner ON assigner.id = r.assigned_by
  LEFT JOIN agriculturists ag ON ag.id = r.assigned_agriculturist_id
`;

/**
 * A farmer submits a report. Written by POST /api/reports, always
 * on behalf of the authenticated farmer - farmer_id is never taken
 * from the request body. Also files the farmer's scan photos and
 * notifies every active admin.
 */
export async function createReport(
  farmerId: number,
  input: CreateReportInput
): Promise<{ id: number }> {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [result] = await connection.query<ResultSetHeader>(
      `INSERT INTO reports
         (farmer_id, barangay, municipality, total_scans, affected_scans,
          healthy_scans, disease_breakdown, estimated_area_hectares, remarks)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        farmerId,
        input.barangay || null,
        input.municipality || null,
        input.totalScans,
        input.affectedScans,
        input.healthyScans,
        input.diseaseBreakdown ? JSON.stringify(input.diseaseBreakdown) : null,
        input.estimatedAreaHectares ?? null,
        input.remarks || null,
      ]
    );

    const reportId = result.insertId;

    if (input.images && input.images.length > 0) {
      const values = input.images.map(() => '(?, ?, ?, ?, ?, ?)').join(', ');
      const params = input.images.flatMap((img) => [
        reportId,
        img.imagePath,
        img.classLabel || null,
        img.displayName || null,
        img.confidenceScore ?? null,
        img.riskLevel ?? null,
      ]);
      await connection.query(
        `INSERT INTO report_images
           (report_id, image_path, class_label, display_name, confidence_score, risk_level)
         VALUES ${values}`,
        params
      );
    }

    await connection.commit();

    // ---- Notify the CAO (outside the transaction) ----
    const [farmerRows] = await pool.query<RowDataPacket[]>(
      `SELECT full_name FROM users WHERE id = ? LIMIT 1`,
      [farmerId]
    );
    const farmerName = (farmerRows[0]?.full_name as string) ?? 'A farmer';
    const barangay = input.barangay || 'an unspecified barangay';
    const topDisease =
      input.diseaseBreakdown && input.diseaseBreakdown.length > 0
        ? input.diseaseBreakdown
            .slice()
            .sort((a, b) => b.count - a.count)[0].displayName
        : input.affectedScans > 0
          ? 'affected corn leaves'
          : 'a routine check';

    const adminIds = await notificationService.getAdminUserIds();
    await notificationService.createForUsers(adminIds, {
      type: 'report_submitted',
      title: `New report from ${farmerName}`,
      body: `${barangay} - ${topDisease} - ${input.affectedScans} of ${input.totalScans} scans affected`,
      reportId,
    });

    return { id: reportId };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export interface ListReportsOptions {
  status?: ReportStatus;
  barangay?: string;
  page: number;
  pageSize: number;
}

export interface ListReportsResult {
  reports: ReportSummary[];
  total: number;
  unreadCount: number;
  page: number;
  pageSize: number;
}

/** CAO admin only. Newest first, optionally filtered by status and/or barangay. */
export async function listReports(options: ListReportsOptions): Promise<ListReportsResult> {
  const { status, barangay, page, pageSize } = options;
  const offset = (page - 1) * pageSize;

  const conditions: string[] = [];
  const params: (string | number)[] = [];
  if (status) {
    conditions.push('r.status = ?');
    params.push(status);
  }
  if (barangay) {
    conditions.push('r.barangay = ?');
    params.push(barangay);
  }
  const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  const [rows] = await pool.query<ReportRow[]>(
    `${SELECT_REPORT} ${whereClause}
     ORDER BY r.is_read ASC, r.created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  const [countRows] = await pool.query<RowDataPacket[]>(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN is_read = 0 THEN 1 ELSE 0 END) AS unread
     FROM reports r ${whereClause}`,
    params
  );

  return {
    reports: rows.map(toSummary),
    total: Number(countRows[0].total),
    unreadCount: Number(countRows[0].unread ?? 0),
    page,
    pageSize,
  };
}

/** Distinct barangays that have at least one report - for the filter dropdown. */
export async function listReportBarangays(): Promise<string[]> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT DISTINCT barangay FROM reports
     WHERE barangay IS NOT NULL AND barangay <> ''
     ORDER BY barangay ASC`
  );
  return rows.map((r) => String(r.barangay));
}

/** Total unread reports - the Reports nav badge. */
export async function countUnreadReports(): Promise<number> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS unread FROM reports WHERE is_read = 0`
  );
  return Number(rows[0].unread ?? 0);
}

/** CAO admin only. Full detail, including the breakdown snapshot, remarks and photos. */
export async function getReportById(id: number): Promise<ReportDetail> {
  const [rows] = await pool.query<ReportRow[]>(`${SELECT_REPORT} WHERE r.id = ? LIMIT 1`, [id]);
  const row = rows[0];
  if (!row) {
    throw ApiError.notFound('Report not found');
  }

  const [imageRows] = await pool.query<ReportImageRow[]>(
    `SELECT id, report_id, class_label, display_name, image_path, confidence_score, risk_level
     FROM report_images WHERE report_id = ? ORDER BY id ASC`,
    [id]
  );

  return toDetail(row, imageRows);
}

/**
 * Marks a report read the first time the CAO opens it (Messenger
 * style). Idempotent - opening it again is a no-op.
 */
export async function markReportRead(id: number, adminId: number): Promise<void> {
  const [result] = await pool.query<ResultSetHeader>(
    `UPDATE reports
     SET is_read = 1, read_at = NOW(), read_by = ?
     WHERE id = ? AND is_read = 0`,
    [adminId, id]
  );

  if (result.affectedRows === 0) {
    // Either already read, or the id does not exist.
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT id FROM reports WHERE id = ? LIMIT 1`,
      [id]
    );
    if (rows.length === 0) throw ApiError.notFound('Report not found');
  }

  // Opening the report counts as seeing its bell notification(s) too.
  await notificationService.markReadByReport(adminId, id);
}

/**
 * What the 409 says. `clash` is the visit that is in the way; without it
 * (two admins booking at the same instant) the message is generic.
 */
function bookedMessage(
  name: string | null,
  isoDate: string,
  clash?: { assignedTime: string | null; farmerName: string | null }
): string {
  const who = name ?? 'That agriculturist';
  const day = formatLongDate(isoDate);
  const whose = clash?.farmerName ? ` (${clash.farmerName})` : '';

  if (clash && clash.assignedTime === null) {
    return (
      `${who} already has a visit on ${day}${whose} with no set time, which holds the whole day. ` +
      'Give that visit a time first, or pick another day or agriculturist.'
    );
  }
  if (clash && clash.assignedTime !== null) {
    return (
      `${who} is already booked from ${formatVisitSpan(clash.assignedTime)} on ${day}${whose}. ` +
      `A visit takes about ${VISIT_MINUTES / 60} hours and visits cannot overlap - ` +
      'pick a time outside that window, or another day or agriculturist.'
    );
  }
  return `${who} was just booked for that time on ${day}. Pick another time, day or agriculturist.`;
}

/**
 * Moves a report along its lifecycle, records the CAO's optional
 * message, and notifies the farmer. `reviewed_by`/`reviewed_at`
 * track who last acted and when.
 *
 * It also owns the agriculturist assignment: WHO (`agriculturistId`)
 * and WHEN (`assignedDate`, a Manila calendar day, AND `assignedTime`, the
 * start of the visit - both required). One agriculturist can do several
 * visits in a day but never two that overlap (utils/visitSlots.ts: a visit
 * holds them for VISIT_MINUTES). That is checked here with a clear 409,
 * inside a transaction that locks the agriculturist's row so two admins
 * booking the same person at the same moment cannot both win; the unique
 * index uq_reports_agriculturist_slot is the last line of defence.
 *
 * The assignment belongs to `agriculturist_assigned` and later: the other
 * statuses never need an agriculturist or a day. Moving back to a step
 * BEFORE assignment (see utils/reportAssignment.ts) clears it - agriculturist,
 * day and time - and so frees the day; Field Assessment Completed and Resolved
 * leave it as recorded.
 */
export async function updateReportStatus(
  id: number,
  status: AdminSettableStatus,
  reviewerId: number,
  message?: string,
  agriculturistId?: number | null,
  agriculturist?: string,
  assignedDate?: string | null,
  assignedTime?: string | null
): Promise<void> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT r.farmer_id, r.status, r.assigned_agriculturist, r.assigned_agriculturist_id,
            DATE_FORMAT(r.assigned_date, '%Y-%m-%d') AS assigned_date,
            TIME_FORMAT(r.assigned_time, '%H:%i') AS assigned_time,
            u.full_name AS farmer_name
     FROM reports r
     JOIN users u ON u.id = r.farmer_id
     WHERE r.id = ? LIMIT 1`,
    [id]
  );
  const report = rows[0];
  if (!report) {
    throw ApiError.notFound('Report not found');
  }

  // ---- The assignment as it stands, and as this update would leave it ----
  const prevId: number | null =
    report.assigned_agriculturist_id === null ? null : Number(report.assigned_agriculturist_id);
  const prevDate: string | null = (report.assigned_date as string | null) ?? null;
  const prevTime: string | null = (report.assigned_time as string | null) ?? null;

  // Does this update touch the assignment? `agriculturistId` is the
  // modern path (a pick from the CAO directory): a number assigns,
  // `null` clears, `undefined` leaves it. `agriculturist` is a legacy
  // free-text name kept for older callers and only consulted when no id
  // was sent. `assignedDate` moves the visit day.
  let touch = false;
  let nextId: number | null = prevId;
  let nextName: string | null = (report.assigned_agriculturist as string | null) ?? null;

  if (clearsAssignment(status)) {
    // Moved back to a step before assignment (Under Review, Verified, ...):
    // nobody is assigned any more, whatever the request carries. The day is
    // freed on the calendar; the date and time are dropped below because
    // they only mean something with an agriculturist.
    touch = true;
    nextId = null;
    nextName = null;
  } else if (agriculturistId !== undefined) {
    touch = true;
    if (agriculturistId === null) {
      nextId = null;
      nextName = null;
    } else {
      const [agRows] = await pool.query<RowDataPacket[]>(
        `SELECT full_name FROM agriculturists WHERE id = ? LIMIT 1`,
        [agriculturistId]
      );
      if (agRows.length === 0) {
        throw ApiError.badRequest(
          'That agriculturist no longer exists',
          'AGRICULTURIST_NOT_FOUND'
        );
      }
      nextId = agriculturistId;
      nextName = agRows[0].full_name as string;
    }
  } else if (agriculturist !== undefined) {
    touch = true;
    nextId = null;
    nextName = agriculturist.trim() ? agriculturist.trim() : null;
  }

  let nextDate: string | null = prevDate;
  if (assignedDate !== undefined) {
    touch = true;
    nextDate = assignedDate;
  }
  // A visit day only means something for an agriculturist in the directory.
  if (nextId === null) nextDate = null;

  let nextTime: string | null = prevTime;
  if (assignedTime !== undefined) {
    touch = true;
    nextTime = assignedTime;
  }
  // A time of day only means something on a day.
  if (nextDate === null) nextTime = null;

  const agChanged = nextId !== prevId;
  const dateChanged = nextDate !== prevDate;
  const timeChanged = nextTime !== prevTime;

  // "Agriculturist Assigned" without anyone actually assigned is a
  // contradiction - block it here so the API can't be pushed into
  // that state even if the admin UI's own guard is bypassed.
  if (status === 'agriculturist_assigned' && !nextName) {
    throw ApiError.badRequest(
      'Pick an agriculturist before marking this report Agriculturist Assigned.',
      'AGRICULTURIST_REQUIRED'
    );
  }

  // Every NEW assignment needs a day (an unchanged legacy one, made
  // before the calendar existed, may still have none).
  if (nextId !== null && nextDate === null && (agChanged || status === 'agriculturist_assigned')) {
    throw ApiError.badRequest(
      'Pick the date of the visit before assigning an agriculturist.',
      'ASSIGN_DATE_REQUIRED'
    );
  }

  // ... and a time of day. The time is what lets one agriculturist do
  // several visits in one day, so a day without it is not enough (and an
  // existing time cannot be cleared). An unchanged visit made before the
  // time was required may stay as it is until the report is next assigned.
  if (
    nextId !== null &&
    nextDate !== null &&
    nextTime === null &&
    (agChanged || dateChanged || timeChanged || status === 'agriculturist_assigned')
  ) {
    throw ApiError.badRequest(
      'Pick the time of the visit before assigning an agriculturist.',
      'ASSIGN_TIME_REQUIRED'
    );
  }

  // New or moved booking: not in the past (the overlap check comes with the save below).
  if (nextId !== null && nextDate !== null && (agChanged || dateChanged)) {
    if (nextDate < manilaToday()) {
      throw ApiError.badRequest(
        'The visit date cannot be in the past. Pick today or a later day.',
        'ASSIGN_DATE_PAST'
      );
    }
  }

  // Today's visit must not start at a time that has already gone by (at
  // 2:30 PM, 2:30 PM is still fine but 2:29 PM is not). Same rule as the date:
  // only a new or moved booking is checked, so re-saving an unchanged visit
  // that is already under way still works.
  if (
    nextId !== null &&
    nextDate !== null &&
    nextTime !== null &&
    (agChanged || dateChanged || timeChanged) &&
    isVisitTimePast(nextDate, nextTime)
  ) {
    throw ApiError.badRequest(
      `${formatClock(nextTime)} has already passed today. Pick a later time.`,
      'ASSIGN_TIME_PAST'
    );
  }

  // A booking that is new or has moved (someone different, another day OR
  // another time) must not overlap another visit of that agriculturist.
  // Only a report that is still to be visited holds the agriculturist: one
  // being saved as Field Assessment Completed / Resolved is finished, so it
  // is not checked. Bringing a finished report BACK to Assigned makes it
  // hold its (unchanged) slot again, and somebody may have taken that slot
  // in the meantime - so that is checked too.
  const holdsAfter = !isVisitFinished(status);
  const wasFinished = isVisitFinished(String(report.status ?? ''));
  const needsClashCheck =
    holdsAfter &&
    nextId !== null &&
    nextDate !== null &&
    (agChanged || dateChanged || timeChanged || wasFinished);

  const effectiveAgriculturist = nextName;

  const sets: string[] = ['status = ?', 'cao_message = ?'];
  const params: (string | number | null)[] = [status, message || null];
  if (touch) {
    sets.push(
      'assigned_agriculturist_id = ?',
      'assigned_agriculturist = ?',
      'assigned_date = ?',
      'assigned_time = ?'
    );
    params.push(nextId, nextName, nextDate, nextTime);
    if (nextId === null) {
      sets.push('assigned_by = NULL');
    } else if (agChanged || dateChanged || timeChanged) {
      sets.push('assigned_by = ?');
      params.push(reviewerId);
    }
  }
  sets.push(
    'reviewed_by = ?',
    'reviewed_at = NOW()',
    'is_read = 1',
    'read_at = COALESCE(read_at, NOW())',
    'read_by = COALESCE(read_by, ?)'
  );
  params.push(reviewerId, reviewerId, id);

  const connection = await pool.getConnection();
  try {
    // READ COMMITTED: every read below sees whatever other admins have
    // committed so far, never an older snapshot of the day's bookings.
    await connection.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await connection.beginTransaction();

    if (needsClashCheck && nextId !== null && nextDate !== null) {
      // Lock this agriculturist's row: two admins booking the same person at
      // the same moment take turns, so the second one finds the first one's
      // visit in the list below instead of both passing the check.
      await connection.query('SELECT id FROM agriculturists WHERE id = ? FOR UPDATE', [nextId]);

      const [others] = await connection.query<RowDataPacket[]>(
        `SELECT TIME_FORMAT(r.assigned_time, '%H:%i') AS assigned_time, u.full_name AS farmer_name
         FROM reports r
         JOIN users u ON u.id = r.farmer_id
         WHERE r.assigned_agriculturist_id = ? AND r.assigned_date = ? AND r.id <> ?
           AND r.status NOT IN (?)`,
        // A finished visit (assessment completed / resolved) holds nobody.
        [nextId, nextDate, id, [...FINISHED_VISIT_STATUSES]]
      );
      const clash = findClash(
        nextTime,
        others.map((row) => ({
          assignedTime: (row.assigned_time as string | null) ?? null,
          farmerName: (row.farmer_name as string | null) ?? null,
        }))
      );
      if (clash) {
        throw ApiError.conflict(bookedMessage(nextName, nextDate, clash), 'AGRICULTURIST_BOOKED');
      }
    }

    await connection.query<ResultSetHeader>(
      `UPDATE reports SET ${sets.join(', ')} WHERE id = ?`,
      params
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    // A server still carrying the old unique index (agriculturist, day[, time])
    // refused an identical slot - same answer as the overlap check.
    if (
      (error as { code?: string }).code === 'ER_DUP_ENTRY' &&
      nextId !== null &&
      nextDate !== null
    ) {
      throw ApiError.conflict(bookedMessage(nextName, nextDate), 'AGRICULTURIST_BOOKED');
    }
    throw error;
  } finally {
    connection.release();
  }

  // The acting CAO has plainly seen this report - clear their bell
  // notification(s) for it so the inbox matches the report list.
  await notificationService.markReadByReport(reviewerId, id);

  // ---- Notify the farmer ----
  // These English strings are stored as-is, and the phone translates
  // them by matching them verbatim (mobile/src/utils/notificationText.ts,
  // texts in mobile/src/i18n/translations.ts -> notifications.reportStatus).
  // If you reword one here, reword it there too, or it stays English
  // for Cebuano farmers.
  const label = STATUS_LABEL[status];
  const withName = (base: string): string =>
    effectiveAgriculturist ? `${base} Agriculturist: ${effectiveAgriculturist}.` : base;

  const bodyByStatus: Record<AdminSettableStatus, string> = {
    under_review: 'The City Agriculture Office is now reviewing your report.',
    verified: 'The CAO has verified the disease findings in your report.',
    agriculturist_required: withName(
      'Your report requires an agriculturist field assessment. A visit is being arranged.'
    ),
    agriculturist_assigned: withName(
      'An agriculturist has been assigned to visit and assess your area.'
    ),
    field_assessment_completed:
      'The field assessment for your report has been completed.',
    resolved: 'Your report has been resolved. Thank you for reporting.',
  };

  await notificationService.createForUsers([Number(report.farmer_id)], {
    type: 'report_status',
    title: `Report ${label}`,
    body: message?.trim() ? message.trim() : bodyByStatus[status],
    reportId: id,
  });
}

/** Small counts for the dashboard - how many reports need attention. */
export async function countReportsByStatus(): Promise<Record<ReportStatus, number>> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT status, COUNT(*) AS total FROM reports GROUP BY status`
  );

  const counts: Record<ReportStatus, number> = {
    pending: 0,
    under_review: 0,
    verified: 0,
    agriculturist_required: 0,
    agriculturist_assigned: 0,
    field_assessment_completed: 0,
    resolved: 0,
  };
  for (const row of rows) {
    counts[row.status as ReportStatus] = Number(row.total);
  }
  return counts;
}

-- ============================================================
-- LeafScan AI - Assignment calendar (an agriculturist's visits cannot overlap)
--
-- When the CAO assigns an agriculturist to a report they now also
-- pick the DATE and the TIME of the field visit (both required by the
-- app). Four columns are added to reports:
--
--   reports.assigned_date   DATE   the day of the visit (a plain calendar
--                                  date, no time zone - the app uses
--                                  Asia/Manila days)
--   reports.assigned_time   TIME   the START time of the visit (wall-clock
--                                  'HH:MM', no time zone). The backend
--                                  treats a visit as holding the
--                                  agriculturist for 3 hours.
--   reports.assigned_by     FK     the admin who made the assignment
--   INDEX  (assigned_agriculturist_id, assigned_date, assigned_time)
--
-- One agriculturist may do SEVERAL visits on one day (e.g. 8:00 AM and
-- 11:00 AM) as long as they do not overlap. The overlap rule lives in the
-- backend (utils/visitSlots.ts), which checks it inside a transaction that
-- locks the agriculturist, so there is no UNIQUE key: a visit that is
-- finished (Field Assessment Completed / Resolved) frees its time at once,
-- even before its 3 hours are up, and a new visit may reuse that start time.
--
-- Until 2026-12-16 this file created UNIQUE (assigned_agriculturist_id,
-- assigned_date) - one visit per agriculturist per day - and for a short
-- while a UNIQUE on (agriculturist, date, time). Re-running the file drops
-- either one (step 3); no row is changed.
--
-- Existing assignments keep assigned_date = NULL (or a date with no time).
-- MySQL / MariaDB allow any number of NULLs in a unique index, so old rows
-- can never collide. A visit with a date but no time cannot be shown not
-- to overlap anything, so the app treats it as holding that whole day
-- until somebody gives it a time.
--
-- Run after add_agriculturists.sql. Safe to re-run ANY number of times:
-- every step is guarded via information_schema, so running it again on a
-- server that already has an older copy of this file just adds whatever
-- is missing (e.g. assigned_time) or swaps the old index.
-- Run it BEFORE deploying the matching backend: the new code reads
-- these columns.
-- ============================================================

USE leafscan_ai;

SET @db := DATABASE();

-- ------------------------------------------------------------
-- 1. reports.assigned_date
-- ------------------------------------------------------------

SET @has := (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = @db AND table_name = 'reports' AND column_name = 'assigned_date'
);
SET @sql := IF(@has = 0,
  'ALTER TABLE reports
     ADD COLUMN assigned_date DATE DEFAULT NULL AFTER assigned_agriculturist_id',
  'SELECT "reports.assigned_date already present"');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ------------------------------------------------------------
-- 1b. reports.assigned_time (time of day of the visit, optional)
-- ------------------------------------------------------------

SET @has := (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = @db AND table_name = 'reports' AND column_name = 'assigned_time'
);
SET @sql := IF(@has = 0,
  'ALTER TABLE reports
     ADD COLUMN assigned_time TIME DEFAULT NULL AFTER assigned_date',
  'SELECT "reports.assigned_time already present"');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ------------------------------------------------------------
-- 2. reports.assigned_by (who made the assignment)
-- ------------------------------------------------------------

SET @has := (
  SELECT COUNT(*) FROM information_schema.columns
  WHERE table_schema = @db AND table_name = 'reports' AND column_name = 'assigned_by'
);
SET @sql := IF(@has = 0,
  'ALTER TABLE reports
     ADD COLUMN assigned_by INT UNSIGNED DEFAULT NULL AFTER assigned_date',
  'SELECT "reports.assigned_by already present"');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @has_fk := (
  SELECT COUNT(*) FROM information_schema.table_constraints
  WHERE table_schema = @db AND table_name = 'reports'
    AND constraint_name = 'fk_reports_assigned_by'
);
SET @sql := IF(@has_fk = 0,
  'ALTER TABLE reports
     ADD CONSTRAINT fk_reports_assigned_by
       FOREIGN KEY (assigned_by) REFERENCES users (id)
       ON DELETE SET NULL ON UPDATE CASCADE',
  'SELECT "fk_reports_assigned_by already present"');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ------------------------------------------------------------
-- 3. Indexes for the no-double-booking rule
--    There used to be a UNIQUE key here: first (agriculturist, day) - one
--    visit per day - and, for a few days, (agriculturist, day, start time).
--    Neither can stay: a finished visit (Field Assessment Completed /
--    Resolved) no longer holds the agriculturist, so a new visit may take
--    exactly the start time a finished one had, and a unique key would
--    refuse it. The overlap rule is enforced by the backend instead, inside
--    a transaction that locks the agriculturist row, so two admins cannot
--    book the same person at the same moment. This step leaves a plain
--    index to keep that lookup fast, then drops any older UNIQUE key. The
--    plain index is added FIRST so there is never a moment without an index
--    to serve the foreign key / the lookup. No row is changed.
-- ------------------------------------------------------------

SET @has_idx := (
  SELECT COUNT(*) FROM information_schema.statistics
  WHERE table_schema = @db AND table_name = 'reports'
    AND index_name = 'idx_reports_agriculturist_slot'
);
SET @sql := IF(@has_idx = 0,
  'ALTER TABLE reports
     ADD INDEX idx_reports_agriculturist_slot (assigned_agriculturist_id, assigned_date, assigned_time)',
  'SELECT "idx_reports_agriculturist_slot already present"');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @has_slot_uq := (
  SELECT COUNT(*) FROM information_schema.statistics
  WHERE table_schema = @db AND table_name = 'reports'
    AND index_name = 'uq_reports_agriculturist_slot'
);
SET @sql := IF(@has_slot_uq > 0,
  'ALTER TABLE reports DROP INDEX uq_reports_agriculturist_slot',
  'SELECT "unique (agriculturist, day, time) key already gone"');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @has_old := (
  SELECT COUNT(*) FROM information_schema.statistics
  WHERE table_schema = @db AND table_name = 'reports'
    AND index_name = 'uq_reports_agriculturist_date'
);
SET @sql := IF(@has_old > 0,
  'ALTER TABLE reports DROP INDEX uq_reports_agriculturist_date',
  'SELECT "old one-visit-per-day key already gone"');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ============================================================
-- END
-- ============================================================

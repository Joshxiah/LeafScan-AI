-- ============================================================
-- LeafScan AI - Assignment calendar (one visit per agriculturist per day)
--
-- When the CAO assigns an agriculturist to a report they now also
-- pick the DATE (and optionally the TIME) of the field visit. Four
-- columns are added to reports, and a UNIQUE index makes it impossible (even if two admins
-- click at the same moment) to book the same agriculturist twice on
-- the same date:
--
--   reports.assigned_date   DATE   the day of the visit (a plain calendar
--                                  date, no time zone - the app uses
--                                  Asia/Manila days)
--   reports.assigned_time   TIME   the time of day of the visit (optional,
--                                  wall-clock 'HH:MM', no time zone)
--   reports.assigned_by     FK     the admin who made the assignment
--   UNIQUE (assigned_agriculturist_id, assigned_date)
--
-- Existing assignments keep assigned_date = NULL. MySQL / MariaDB
-- allow any number of NULLs in a unique index, so old rows can never
-- collide; they simply do not appear on the calendar until someone
-- gives them a date.
--
-- Run after add_agriculturists.sql. Safe to re-run ANY number of times:
-- every step is guarded via information_schema, so running it again on a
-- server that already has an older copy of this file just adds whatever
-- is missing (e.g. assigned_time).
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
-- 3. The no-double-booking rule
-- ------------------------------------------------------------

SET @has_idx := (
  SELECT COUNT(*) FROM information_schema.statistics
  WHERE table_schema = @db AND table_name = 'reports'
    AND index_name = 'uq_reports_agriculturist_date'
);
SET @sql := IF(@has_idx = 0,
  'ALTER TABLE reports
     ADD UNIQUE KEY uq_reports_agriculturist_date (assigned_agriculturist_id, assigned_date)',
  'SELECT "uq_reports_agriculturist_date already present"');
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- ============================================================
-- END
-- ============================================================

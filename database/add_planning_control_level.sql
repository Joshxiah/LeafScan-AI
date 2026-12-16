-- ============================================================
-- LeafScan AI - Level 5 ("planning") in treatment_recommendations.control_level
--
-- WHAT THIS FIXES
-- Admin web > Recommendations > Edit (or Add) > "Level 5 · Long-term
-- planning" > Save changes  ->  "Internal server error".
--
-- Cause: the control_level column is an ENUM, and on a database that has
-- not had the December 2026 content update the ENUM still stops at Level 4
-- ('prevention', 'cultural', 'monitoring', 'chemical'). MySQL refuses the
-- value 'planning' ("Data truncated for column 'control_level'", error
-- 1265) while strict mode is on - which is the default on the VPS - and
-- the API can only answer with a generic 500. (XAMPP's default config is
-- not strict: there the same save would quietly store a BLANK level
-- instead, so the bug can hide on a local copy.)
--
-- WHAT IT DOES
-- Appends 'planning' to the ENUM and nothing else: no row is read or
-- changed, no text is rewritten, and every value the column already has
-- is kept, so no row can be truncated.
--
-- WHEN TO RUN IT
-- On every database (local AND the VPS) that has no Level 5 yet, BEFORE
-- saving anything as Level 5. update_disease_content.sql also adds this
-- value, but it additionally rewrites the starter text and replaces the
-- starter rows - run THIS file if you only want Level 5 to work, without
-- touching any content. Safe to re-run any number of times: if 'planning'
-- is already there it does nothing.
--
-- Check afterwards:
--   SELECT column_type FROM information_schema.columns
--   WHERE table_schema = 'leafscan_ai' AND table_name = 'treatment_recommendations'
--     AND column_name = 'control_level';
--   -> enum('prevention','cultural','monitoring','chemical','planning')
-- ============================================================

USE leafscan_ai;

SET @db := DATABASE();

SET @type := (
  SELECT column_type FROM information_schema.columns
  WHERE table_schema = @db AND table_name = 'treatment_recommendations' AND column_name = 'control_level'
);

SET @sql := IF(@type IS NULL,
  'SELECT "treatment_recommendations.control_level is missing - run add_treatment_control_levels.sql first"',
  IF(@type LIKE '%''planning''%',
    'SELECT "control_level already has planning"',
    CONCAT(
      'ALTER TABLE treatment_recommendations MODIFY COLUMN control_level ',
      REPLACE(@type, ')', ', ''planning'')'),
      ' DEFAULT NULL'
    )
  )
);
PREPARE s FROM @sql; EXECUTE s; DEALLOCATE PREPARE s;

-- ============================================================
-- END
-- ============================================================

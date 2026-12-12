-- ============================================================
-- LeafScan AI - remove "wear gloves and a mask, and" from Level 4
--
-- The Level 4 (chemical) treatment of the three diseases ends with a
-- one-line safety sentence, e.g.
--     "Fungicides are poisonous: wear gloves and a mask, and follow the label."
-- The red PPE warning box the apps show under every Level 4 treatment
-- already lists gloves and a mask, so that part is removed from the text.
-- What is left reads:
--     "Fungicides are poisonous: follow the label."
--     "Peligroso ang fungicide: sunda ang label."
--
-- English and Cebuano are changed together. It matches only the exact
-- phrase (the old "Chemicals are poisonous - ..." wording too), so
-- anything else in a row - including edits the CAO made in the admin
-- platform - is left alone. Gray leaf spot and northern leaf blight rows
-- are only changed if they actually contain the phrase.
--
-- update_disease_content.sql already has the shortened text for a fresh
-- run; THIS file is for a database that already holds the old text.
--
-- Safe to run more than once. Run it on the local database AND on the
-- production server:
--     mysql -u <user> -p leafscan_ai < database/remove_ppe_phrase_level4.sql
-- ============================================================

USE leafscan_ai;
SET NAMES utf8mb4;

UPDATE treatment_recommendations
SET recommendation_text     = REPLACE(recommendation_text,
                                      'wear gloves and a mask, and ', ''),
    recommendation_text_ceb = REPLACE(recommendation_text_ceb,
                                      'magsuot og guwantes ug mask, ug ', '')
WHERE control_level = 'chemical'
  AND disease_id IN (
        SELECT id FROM diseases
        WHERE class_label IN ('southern_rust', 'gray_leaf_spot', 'northern_leaf_blight')
  );

-- Check: this must return NO rows. Anything listed still has the phrase
-- (for example because the CAO rewrote the sentence by hand).
SELECT d.class_label, t.id, t.title
FROM treatment_recommendations t
JOIN diseases d ON d.id = t.disease_id
WHERE t.control_level = 'chemical'
  AND (t.recommendation_text     LIKE '%gloves and a mask%'
    OR t.recommendation_text_ceb LIKE '%guwantes ug mask%');

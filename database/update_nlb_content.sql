-- ============================================================
-- SUPERSEDED 2026-12-11 - DO NOT RUN. update_disease_content.sql now holds
-- the final text of all three diseases (Levels 1-5, both languages). Running
-- this file after it would put the older wording back. Kept for history.
-- ============================================================
-- ============================================================
-- LeafScan AI - Northern Leaf Blight: how it survives / spreads,
-- and the "see the table below" variety advice (English + Cebuano)
--
-- Changes ONLY northern_leaf_blight:
--
--  a) Description - adds how the fungus survives (leftover corn
--     residue when there is no crop rotation or minimum tillage is
--     used) and how it spreads (rain splash and wind), to the first
--     paragraph, the same place Southern Rust keeps this.
--     The old last "Favorable conditions" bullet ("Infected leftover
--     corn plants ... rain splash and wind spread its spores") said the
--     same thing, so it is removed.
--
--  b) Treatment, Level 1 (prevention) "Resistant Varieties" - now just
--     "Plant resistant varieties. See the table below.", because the
--     app shows the variety table in a dropdown right under it
--     (mobile/src/data/resistantVarieties.ts).
--
-- Why not re-run update_disease_content.sql instead: that file deletes
-- and re-inserts every starter treatment. This one edits text in place
-- and leaves everything else alone. update_disease_content.sql carries
-- the same new wording, so a fresh install ends up identical.
--
-- Safe for text the CAO already edited in the admin platform:
--  - the description edits are a find-and-replace on the original
--    sentence, so a description the CAO rewrote (no longer containing
--    that sentence) is left as it is;
--  - the treatment edit only touches the starter row (created_by IS NULL).
-- The SELECT at the end shows the result - check all four columns.
--
-- Wording in both languages is the user's own; the Cebuano spells
-- "puli-puli" and "table" exactly as supplied.
--
-- Run ONCE per database (the local one, then the VPS one). Re-runnable:
-- a second run changes nothing.
-- ============================================================

-- ------------------------------------------------------------
-- a) Description, English
-- ------------------------------------------------------------
UPDATE diseases
SET description = REPLACE(
      REPLACE(
        description,
        'even while the corn is still young.',
        'even while the corn is still young. The fungus survives in leftover corn residue (stalks and leaves) when there is no crop rotation or when minimum tillage is used. Spores are spread by rain splash and wind.'
      ),
      '\nInfected leftover corn plants in the field. The fungus survives there, and rain splash and wind spread its spores.',
      ''
    )
WHERE class_label = 'northern_leaf_blight'
  AND description NOT LIKE '%leftover corn residue%';

-- ------------------------------------------------------------
-- a) Description, Cebuano
-- ------------------------------------------------------------
UPDATE diseases
SET description_ceb = REPLACE(
      REPLACE(
        description_ceb,
        'bisan bata pa ang mais.',
        'bisan bata pa ang mais. Mabuhi ang fungus sa nahabilin nga punoan ug dahon sa mais (residue) kung walay pag puli-puli sa tanom o kung minimum tillage (gamay ra nga pagdaro) ang gigamit. Mokaylap ang mga spore pinaagi sa pisik sa ulan ug sa hangin.'
      ),
      '\nNataptan nga salin sa tanom nga mais sa uma. Didto mabuhi ang fungus, ug ang mga spore niini gikatag sa tumpak sa ulan ug sa hangin.',
      ''
    )
WHERE class_label = 'northern_leaf_blight'
  AND description_ceb NOT LIKE '%nahabilin nga punoan ug dahon%';

-- ------------------------------------------------------------
-- b) Level 1 (prevention) "Resistant Varieties" card, both languages
-- ------------------------------------------------------------
UPDATE treatment_recommendations tr
JOIN diseases d ON d.id = tr.disease_id
SET tr.recommendation_text     = 'Plant resistant varieties. See the table below.',
    tr.recommendation_text_ceb = 'Pagtanom og mga variety nga resistant. Tan-awa ang table sa ubos.'
WHERE d.class_label = 'northern_leaf_blight'
  AND tr.control_level = 'prevention'
  AND tr.title = 'Resistant Varieties'
  AND tr.created_by IS NULL;

-- ------------------------------------------------------------
-- Check: each row should show its new sentence (1 = yes).
-- A 0 means that text was rewritten by the CAO and was left alone.
-- ------------------------------------------------------------
SELECT 'description (en)' AS field,
       description LIKE '%leftover corn residue%' AS has_new_text
FROM diseases WHERE class_label = 'northern_leaf_blight'
UNION ALL
SELECT 'description (ceb)',
       description_ceb LIKE '%nahabilin nga punoan ug dahon%'
FROM diseases WHERE class_label = 'northern_leaf_blight'
UNION ALL
SELECT 'resistant varieties card (en)',
       tr.recommendation_text = 'Plant resistant varieties. See the table below.'
FROM treatment_recommendations tr
JOIN diseases d ON d.id = tr.disease_id
WHERE d.class_label = 'northern_leaf_blight' AND tr.control_level = 'prevention'
UNION ALL
SELECT 'resistant varieties card (ceb)',
       tr.recommendation_text_ceb = 'Pagtanom og mga variety nga resistant. Tan-awa ang table sa ubos.'
FROM treatment_recommendations tr
JOIN diseases d ON d.id = tr.disease_id
WHERE d.class_label = 'northern_leaf_blight' AND tr.control_level = 'prevention';

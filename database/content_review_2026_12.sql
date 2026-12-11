-- ============================================================
-- SUPERSEDED 2026-12-11 - DO NOT RUN. update_disease_content.sql now holds
-- the final text of all three diseases (Levels 1-5, both languages). Running
-- this file after it would put the older wording back. Kept for history.
-- ============================================================
-- ============================================================
-- LeafScan AI - December 2026 content review
--
-- Applies the CAO content review to the Disease Library text
-- (English + Cebuano are changed together, row by row):
--
--   1. Cebuano wording
--        Pag-ilis-ilis sa Tanom -> Pag puli-puli sa tanom (crop rotation)
--        harvest (corn)         -> sanggi   ("ani" is kept ONLY for rice;
--                                  this app is corn-only, so it no longer
--                                  appears in the Library text)
--        idaro                  -> daruhon
--        Pagbantay sa Uma       -> Pag monitor sa uma (Field Monitoring)
--        The plowing step now says why: so the fungus has no place to
--        live or survive.
--
--   2. Chemical control (all diseases)
--        - no brand / trade names (removed "Etiage SC 300", "Armure")
--        - no instruction to mix chemicals ("usa ra o gisagol" /
--          "alone or combined" removed; the text now says use ONE product)
--        - the one-line "wear gloves and a mask" sentence is removed from
--          the rows: the apps now show a full PPE warning box under every
--          chemical-level treatment (gloves, mask, long sleeves, boots, eye
--          protection, wash after use, follow the label, no cocktails).
--          Because the box is tied to the level, rows the CAO adds later
--          get it too.
--
--   3. New level 5 "planning" (Long-term planning / Dugay nga Pagplano)
--        for ALL three diseases (southern_rust, gray_leaf_spot,
--        northern_leaf_blight; "healthy" is not a disease):
--          a) Crop insurance (PCIC)
--        (The rotation-crops row that used to be b) was moved to Level 2
--        by the 2026-12-10 content brief - see content_update_2026_12_10.sql.)
--        The resistant-variety table is NOT in this file - see the
--        note at the bottom.
--
-- It changes text with targeted REPLACE() calls, not whole-row
-- overwrites, so anything else the CAO edited in a row survives. Every
-- statement is idempotent: run it again and nothing changes.
--
-- Run ONCE on every database (local, then the production server), after
-- update_disease_content.sql. disease ids and class_label values are
-- not touched.
--
-- The Cebuano below was written by Claude, not reviewed by a native
-- speaker - a CAO agronomist should check the wording, and confirm the
-- rotation-crop lists, before farmers rely on it.
-- ============================================================

USE leafscan_ai;
SET NAMES utf8mb4;

-- ------------------------------------------------------------
-- 1. control_level: add level 5 ("planning")
-- ------------------------------------------------------------
ALTER TABLE treatment_recommendations
  MODIFY COLUMN control_level
    ENUM('prevention', 'cultural', 'monitoring', 'chemical', 'planning')
    DEFAULT NULL;

-- ------------------------------------------------------------
-- 2. Cebuano wording (title_ceb, recommendation_text_ceb,
--    application_method_ceb, preventive_measures_ceb)
-- ------------------------------------------------------------

-- Crop rotation: "Pag-ilis-ilis sa Tanom" / "pag-ilis og tanom" -> "Pag puli-puli"
UPDATE treatment_recommendations SET
  title_ceb               = REPLACE(title_ceb, 'Pag-ilis-ilis sa Tanom', 'Pag puli-puli sa tanom'),
  recommendation_text_ceb = REPLACE(recommendation_text_ceb, 'Pag-ilis og tanom', 'Pag puli-puli og tanom'),
  application_method_ceb  = REPLACE(application_method_ceb, 'Pag-ilis og tanom', 'Pag puli-puli og tanom'),
  preventive_measures_ceb = REPLACE(preventive_measures_ceb, 'Pag-ilis og tanom', 'Pag puli-puli og tanom');

UPDATE treatment_recommendations SET
  recommendation_text_ceb = REPLACE(recommendation_text_ceb, 'pag-ilis og tanom', 'pag puli-puli og tanom'),
  application_method_ceb  = REPLACE(application_method_ceb, 'pag-ilis og tanom', 'pag puli-puli og tanom'),
  preventive_measures_ceb = REPLACE(preventive_measures_ceb, 'pag-ilis og tanom', 'pag puli-puli og tanom');

-- Plow under: "idaro" -> "daruhon"
UPDATE treatment_recommendations SET
  recommendation_text_ceb = REPLACE(REPLACE(recommendation_text_ceb, 'Idaro', 'Daruhon'), 'idaro', 'daruhon'),
  application_method_ceb  = REPLACE(REPLACE(application_method_ceb, 'Idaro', 'Daruhon'), 'idaro', 'daruhon'),
  preventive_measures_ceb = REPLACE(REPLACE(preventive_measures_ceb, 'Idaro', 'Daruhon'), 'idaro', 'daruhon');

-- Harvest of corn: "ani" -> "sanggi" (only the harvest / yield uses; the
-- word "ani" also means "this" in Cebuano, which is why these are exact
-- phrases and not a bulk replace)
UPDATE treatment_recommendations SET
  recommendation_text_ceb = REPLACE(REPLACE(REPLACE(REPLACE(recommendation_text_ceb,
    'sa ani,', 'sa sanggi,'), 'sa ani ', 'sa sanggi '), 'ang ani.', 'ang sanggi.'), 'ang ani,', 'ang sanggi,'),
  application_method_ceb = REPLACE(REPLACE(application_method_ceb, 'sa ani,', 'sa sanggi,'), 'sa ani ', 'sa sanggi '),
  preventive_measures_ceb = REPLACE(REPLACE(preventive_measures_ceb, 'sa ani,', 'sa sanggi,'), 'sa ani ', 'sa sanggi ');

UPDATE diseases SET
  description_ceb = REPLACE(REPLACE(REPLACE(REPLACE(description_ceb,
    'sa ani,', 'sa sanggi,'), 'sa ani ', 'sa sanggi '), 'ang ani.', 'ang sanggi.'), 'ang ani,', 'ang sanggi,'),
  symptoms_ceb = REPLACE(REPLACE(REPLACE(REPLACE(symptoms_ceb,
    'sa ani,', 'sa sanggi,'), 'sa ani ', 'sa sanggi '), 'ang ani.', 'ang sanggi.'), 'ang ani,', 'ang sanggi,');

-- Field monitoring step: "Pagbantay sa Uma" -> "Pag monitor sa uma"
-- (English title "Field Monitoring" is unchanged; the step already exists
-- for all three diseases.)
UPDATE treatment_recommendations SET title_ceb = 'Pag monitor sa uma'
WHERE title_ceb = 'Pagbantay sa Uma';

-- Plowing step: say WHY (no place for the fungus to live or survive)
UPDATE treatment_recommendations SET
  recommendation_text = REPLACE(recommendation_text,
    'so the fungus has nowhere to survive', 'so the fungus has no place to live or survive'),
  recommendation_text_ceb = REPLACE(recommendation_text_ceb,
    'aron walay kabuhian ang fungus', 'aron walay kapuy-an o kabuhian ang fungus');

-- ------------------------------------------------------------
-- 3. Chemical control: no brand names, no mixing, PPE moves to the box
-- ------------------------------------------------------------

-- 3a. Southern rust: "(alone or combined)" / "(usa ra o gisagol)" -> use ONE product
UPDATE treatment_recommendations SET
  recommendation_text = REPLACE(recommendation_text,
    'Fungicides containing propiconazole, pyraclostrobin, picoxystrobin, azoxystrobin, trifloxystrobin, or prothioconazole (alone or combined) can be used.',
    'Use only ONE fungicide product, with one of these active ingredients: propiconazole, pyraclostrobin, picoxystrobin, azoxystrobin, trifloxystrobin, or prothioconazole.'),
  recommendation_text_ceb = REPLACE(recommendation_text_ceb,
    'Mahimong gamiton ang fungicide nga adunay propiconazole, pyraclostrobin, picoxystrobin, azoxystrobin, trifloxystrobin, o prothioconazole (usa ra o gisagol).',
    'Usa lang ka produkto sa fungicide ang gamiton, nga adunay usa niini nga active ingredient: propiconazole, pyraclostrobin, picoxystrobin, azoxystrobin, trifloxystrobin, o prothioconazole.');

-- 3b. Brand names -> removed (the product is chosen with the CAO, by active
--     ingredient; no example product is named)
UPDATE treatment_recommendations SET
  recommendation_text = REPLACE(REPLACE(recommendation_text,
    ', for example Etiage SC 300', ''),
    ' Example fungicide: Armure (difenoconazole + propiconazole).', ''),
  recommendation_text_ceb = REPLACE(REPLACE(recommendation_text_ceb,
    ', pananglitan ang Etiage SC 300', ''),
    ' Pananglitan nga fungicide: Armure (difenoconazole + propiconazole).', '');

-- 3c. The one-line PPE sentence -> replaced by the PPE warning box in the apps
UPDATE treatment_recommendations SET
  recommendation_text = REPLACE(REPLACE(recommendation_text,
    ' Fungicides are poisonous: wear gloves and a mask, and follow the label.', ''),
    ' Chemicals are poisonous - wear gloves and a mask, and follow the label.', ''),
  recommendation_text_ceb = REPLACE(REPLACE(recommendation_text_ceb,
    ' Peligroso ang fungicide: magsuot og guwantes ug mask, ug sunda ang label.', ''),
    ' Peligroso ang kemikal - magsuot og guwantes ug mask, ug sunda ang label.', '');

-- ------------------------------------------------------------
-- 4. Level 5 "planning" - ALL three diseases
--    (insurance + rotation crops; one row each, English + Cebuano)
-- ------------------------------------------------------------

-- 4a. Crop insurance (PCIC) - identical for every disease; the crop is
--     corn (mais) because the app and its model are corn-only.
INSERT INTO treatment_recommendations
    (disease_id, title, title_ceb, recommendation_text, recommendation_text_ceb,
     control_level, is_active)
SELECT d.id, g.title, g.title_ceb, g.text_en, g.text_ceb, 'planning', 1
FROM diseases d
CROSS JOIN (
    SELECT 'Crop Insurance (PCIC)' AS title,
           'Insurance sa Tanom' AS title_ceb,
           'Make sure your corn is insured with PCIC so you can receive payment if your harvest is damaged by the disease.' AS text_en,
           'Siguraduha nga naka-insure ang inyong mais sa PCIC aron makadawat kamo og bayad kon madaot ang inyong sanggi tungod sa sakit.' AS text_ceb
) AS g
WHERE d.class_label IN ('southern_rust', 'gray_leaf_spot', 'northern_leaf_blight')
  AND NOT EXISTS (
    SELECT 1 FROM treatment_recommendations x
    WHERE x.disease_id = d.id AND x.control_level = 'planning' AND x.title = g.title
  );

-- 4b. (Rotation crops) - REMOVED by the 2026-12-10 content brief: rotation
--     is now a Level 2 (cultural) "Crop Rotation" row (see update_disease_content.sql)
--     and Level 5 holds only the insurance row. content_update_2026_12_10.sql
--     deletes the old Level 5 "Rotation Crops (Non-Host)" rows from a database
--     that already has them.

-- ------------------------------------------------------------
-- NOT in this file: the resistant / tolerant variety table (level 5, part c)
--
-- No Philippine source (DA, NSIC/BPI, PhilMaize, PhilRice, CAO) with a
-- published reaction rating for a named variety could be confirmed for
-- southern rust, gray leaf spot or northern leaf blight, and nothing
-- is invented. The table lives in the mobile app
-- (mobile/src/data/resistantVarieties.ts). Its only rows (Pioneer
-- P3645YR, from the 2026-12-10 content brief) are marked "TO VERIFY"
-- until the CAO confirms them.
-- ============================================================
-- END
-- ============================================================

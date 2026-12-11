-- ============================================================
-- SUPERSEDED 2026-12-11 - DO NOT RUN. update_disease_content.sql now holds
-- the final text of all three diseases (Levels 1-5, both languages). Running
-- this file after it would put the older wording back. Kept for history.
-- ============================================================
-- ============================================================
-- LeafScan AI - content update from the 2026-12-10 content brief
--
-- The brief (Cebuano text for Gray Leaf Spot, Northern Leaf Blight and
-- Southern Rust) is applied to the Disease Library text. English and
-- Cebuano are changed together, row by row; the English is a translation
-- of the brief by Claude (the Level 5 English line is the brief's own).
--
--   1. Crop rotation moves from Level 5 to Level 2 (cultural), with the
--      brief's shorter wording, for gray leaf spot and northern leaf blight:
--        "Pagpuli-puli og tanom nga dili host sama sa soybean, mongo, mani,
--         batong o kamote. Ayaw ipuli ang sorghum kay host usab kini sa sakit."
--      The long Level 5 "Rotation Crops (Non-Host)" rows are deleted for
--      ALL three diseases (the brief has no rotation row at Level 5, and
--      none for southern rust at all).
--   2. Level 5 now holds only the PCIC insurance row, with the brief's text.
--      The brief writes the harvest as "ani"; this file writes "sanggi",
--      the December review's word for a corn harvest.
--   3. Gray leaf spot residue step: "Human sa pag sanggi, ..." (was
--      "Human sa sanggi, ...").
--   4. Northern leaf blight, Level 4: the brief names active ingredients
--      (no brand), spray early, follow the label and wear PPE. The brief's
--      "(o mga kombinasyon niini)" is NOT carried over - the December
--      review removed all advice to combine chemicals (see the lint in
--      scripts/check-translation-sync.mjs).
--
-- NOT changed, although the pasted brief differs (the December review and
-- the NLB edit are newer decisions): "Pag monitor sa uma" (brief:
-- "Pagbantay sa Uma"), "Usa lang ka produkto..." for southern rust (brief:
-- "usa ra o gisagol"), the one-line PPE sentences (the red PPE box says
-- it), "kapuy-an o" in the residue step, the NLB description (how the
-- fungus survives / spreads) and the NLB Level 1 card ("see the table
-- below"), and the removal of the outdated NLB synonyms.
--
-- The variety table (Pioneer P3645YR) is not in the database: it is
-- mobile/src/data/resistantVarieties.ts.
--
-- Only starter rows (created_by IS NULL) are touched; rows the CAO wrote
-- or edited in the admin platform are left alone. Every statement is
-- idempotent: run it again and nothing changes.
--
-- Run ONCE per database (local, then the VPS), after
-- content_review_2026_12.sql. The SELECT at the end shows the result.
--
-- The English and Cebuano were not reviewed by a native speaker - the
-- CAO should check the wording before farmers rely on it.
-- ============================================================

USE leafscan_ai;
SET NAMES utf8mb4;

-- ------------------------------------------------------------
-- 1a. Level 2 "Crop Rotation": new wording (gray leaf spot, northern leaf blight)
-- ------------------------------------------------------------
UPDATE treatment_recommendations tr
JOIN diseases d ON d.id = tr.disease_id
SET tr.title_ceb = 'Pagpuli-puli sa Tanom',
    tr.recommendation_text =
      'Rotate with a non-host crop such as soybean, mungbean (mongo), peanut (mani), batong, or sweet potato (kamote). Do not rotate with sorghum, because it is also a host of the disease.',
    tr.recommendation_text_ceb =
      'Pagpuli-puli og tanom nga dili host sama sa soybean, mongo, mani, batong o kamote. Ayaw ipuli ang sorghum kay host usab kini sa sakit.'
WHERE d.class_label IN ('gray_leaf_spot', 'northern_leaf_blight')
  AND tr.control_level = 'cultural'
  AND tr.title = 'Crop Rotation'
  AND tr.created_by IS NULL;

-- ------------------------------------------------------------
-- 1b. Level 5: the long "Rotation Crops (Non-Host)" row goes (all three diseases)
-- ------------------------------------------------------------
DELETE tr FROM treatment_recommendations tr
JOIN diseases d ON d.id = tr.disease_id
WHERE tr.control_level = 'planning'
  AND tr.title = 'Rotation Crops (Non-Host)'
  AND tr.created_by IS NULL
  AND d.class_label IN ('southern_rust', 'gray_leaf_spot', 'northern_leaf_blight');

-- ------------------------------------------------------------
-- 2. Level 5 "Insurance sa Tanom": the brief's text (all three diseases)
-- ------------------------------------------------------------
UPDATE treatment_recommendations tr
JOIN diseases d ON d.id = tr.disease_id
SET tr.title_ceb = 'Insurance sa Tanom',
    tr.recommendation_text =
      'Make sure your corn is insured with PCIC so you can receive payment if your harvest is damaged by the disease.',
    tr.recommendation_text_ceb =
      'Siguraduha nga naka-insure ang inyong mais sa PCIC aron makadawat kamo og bayad kon madaot ang inyong sanggi tungod sa sakit.'
WHERE d.class_label IN ('southern_rust', 'gray_leaf_spot', 'northern_leaf_blight')
  AND tr.control_level = 'planning'
  AND tr.title = 'Crop Insurance (PCIC)'
  AND tr.created_by IS NULL;

-- ------------------------------------------------------------
-- 3. Gray leaf spot residue step: "Human sa pag sanggi, ..."
--    (find-and-replace, so a step the CAO rewrote is left as it is)
-- ------------------------------------------------------------
UPDATE treatment_recommendations tr
JOIN diseases d ON d.id = tr.disease_id
SET tr.recommendation_text_ceb =
      REPLACE(tr.recommendation_text_ceb, 'Human sa sanggi,', 'Human sa pag sanggi,')
WHERE d.class_label = 'gray_leaf_spot'
  AND tr.control_level = 'cultural'
  AND tr.title = 'Residue Management';

-- ------------------------------------------------------------
-- 4. Northern leaf blight, Level 4 "Fungicide Application"
--    (active ingredients only, no brand, nothing about combining)
-- ------------------------------------------------------------
UPDATE treatment_recommendations tr
JOIN diseases d ON d.id = tr.disease_id
SET tr.recommendation_text =
      'Use a fungicide registered by the FPA for northern leaf blight on corn, such as one with the active ingredient prothioconazole, propiconazole, tebuconazole, azoxystrobin, pyraclostrobin, or trifloxystrobin. Spray early, at the first sign of the disease. Always follow the label and wear PPE.',
    tr.recommendation_text_ceb =
      'Gamita ang fungicide nga rehistrado sa FPA alang sa northern leaf blight sa mais, sama sa adunay active ingredient nga prothioconazole, propiconazole, tebuconazole, azoxystrobin, pyraclostrobin, o trifloxystrobin. I-ispray sa sayo pa, sa unang timailhan sa sakit. Sunda kanunay ang label ug isul-ob ang PPE.'
WHERE d.class_label = 'northern_leaf_blight'
  AND tr.control_level = 'chemical'
  AND tr.title = 'Fungicide Application'
  AND tr.created_by IS NULL;

-- ------------------------------------------------------------
-- Check: expect rotation_rows_left_at_level5 = 0 and 1 in every
-- "has" column that applies. A 0 means the CAO edited that row and it
-- was left alone.
-- ------------------------------------------------------------
SELECT d.class_label,
       SUM(tr.control_level = 'planning' AND tr.title = 'Rotation Crops (Non-Host)')
         AS rotation_rows_left_at_level5,
       SUM(tr.control_level = 'planning' AND tr.title = 'Crop Insurance (PCIC)'
           AND tr.recommendation_text_ceb LIKE '%makadawat kamo og bayad%')
         AS has_new_insurance_text,
       SUM(tr.control_level = 'cultural' AND tr.title = 'Crop Rotation'
           AND tr.title_ceb = 'Pagpuli-puli sa Tanom')
         AS has_new_rotation_row,
       SUM(tr.control_level = 'chemical'
           AND tr.recommendation_text_ceb LIKE '%tebuconazole%')
         AS has_active_ingredient_list
FROM diseases d
JOIN treatment_recommendations tr ON tr.disease_id = d.id
WHERE d.class_label IN ('southern_rust', 'gray_leaf_spot', 'northern_leaf_blight')
GROUP BY d.class_label;
-- Expected: gray_leaf_spot 0,1,1,0 | northern_leaf_blight 0,1,1,1 | southern_rust 0,1,0,0

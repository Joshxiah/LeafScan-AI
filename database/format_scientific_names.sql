-- ============================================================
-- LeafScan AI - scientific names: italic markup + outdated synonyms
--
-- Changes ONLY the three disease rows:
--
--  a) scientific_name now has *asterisks* around the italic part,
--     e.g. '*Puccinia polysora*'. The mobile app and the admin web
--     turn the asterisks into italics. (Rank words such as pv., f. sp.
--     or spp. would go OUTSIDE the asterisks.)
--
--  b) (Removed 2026-12-11: the outdated synonyms Setosphaeria turcica /
--     Helminthosporium turcicum stay in the Northern Leaf Blight text, now in
--     italics. This file no longer removes them.)
--
-- Descriptions are NOT given asterisks. Both apps italicise the known
-- names inside paragraphs by themselves (the list lives in
-- constants/scientificNames.ts), so the text stays easy to edit.
--
-- ORDER OF ROLLOUT: run this AFTER the new mobile build is out and the
-- new admin web is deployed. An older app or admin page would show the
-- asterisks in the scientific-name line literally.
--
-- Run ONCE per database (the local one, then the VPS one), against the
-- leafscan_ai database. Re-runnable: a second run changes nothing.
--
-- Safe for text the CAO already edited in the admin platform:
--  - scientific_name is only changed while it still holds the original
--    plain name;
--  - the synonym removal is a find-and-replace on that one phrase, so a
--    description the CAO rewrote is left as it is.
-- The SELECT at the end shows the result.
-- ============================================================

UPDATE diseases
SET scientific_name = '*Puccinia polysora*'
WHERE class_label = 'southern_rust'
  AND scientific_name = 'Puccinia polysora';

UPDATE diseases
SET scientific_name = '*Cercospora zeae-maydis*'
WHERE class_label = 'gray_leaf_spot'
  AND scientific_name = 'Cercospora zeae-maydis';

UPDATE diseases
SET scientific_name = '*Exserohilum turcicum*'
WHERE class_label = 'northern_leaf_blight'
  AND scientific_name = 'Exserohilum turcicum';

-- ------------------------------------------------------------
-- Check: scientific_name should have asterisks.
-- A scientific_name without asterisks means the CAO had changed it.
-- ------------------------------------------------------------
SELECT class_label,
       scientific_name
FROM diseases
WHERE class_label IN ('southern_rust', 'gray_leaf_spot', 'northern_leaf_blight');

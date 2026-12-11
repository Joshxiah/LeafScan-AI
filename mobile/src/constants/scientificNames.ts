/**
 * Known scientific names, used to italicise them automatically inside
 * any paragraph (descriptions, symptoms, treatments, notes) so nobody
 * has to remember to type *asterisks* around them.
 *
 * To support a new disease, add its full binomial here - ONE string,
 * genus capitalised and epithet lowercase, e.g. 'Bipolaris maydis'.
 * The abbreviated form ("B. maydis") is derived automatically.
 *
 * Matching is whole-word and case-sensitive. A name that carries a
 * rank, e.g. 'Fusarium spp.' or 'Xanthomonas oryzae pv. oryzae', is
 * fine: the rank words (pv., f. sp., spp., sp., var., subsp.) are kept
 * upright and only the Latin parts are italicised.
 *
 * KEEP IN SYNC: this file exists twice, byte-for-byte identical -
 * mobile/src/constants/ and admin-web/src/constants/ (Metro/EAS and
 * Vite cannot safely import from outside their own project folder).
 * `node scripts/check-scientific-names.mjs` fails if the two drift.
 */
export const SCIENTIFIC_NAMES: readonly string[] = [
  // The three corn leaf diseases the AI model recognises.
  'Cercospora zeae-maydis', // Gray leaf spot
  'Exserohilum turcicum', // Northern corn leaf blight
  'Puccinia polysora', // Southern rust

  // Older names (synonyms) of Exserohilum turcicum, still named in the library text.
  'Setosphaeria turcica',
  'Helminthosporium turcicum',

  // The host crop.
  'Zea mays',
];

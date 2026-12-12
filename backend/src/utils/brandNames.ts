/**
 * Pesticide brand / trade names that must never appear in a treatment
 * recommendation. The content rule (see the Recommendations page and
 * the agronomy notes) is: name the ACTIVE INGREDIENT only, in English
 * and in Cebuano alike. A brand name is advertising, it changes from
 * shop to shop, and the CAO cannot vouch for it.
 *
 * This is a safety net, not a complete list - no list of brands can be.
 * It holds the corn fungicide / insecticide / herbicide brands that are
 * commonly sold in the Philippines. Names that are also ordinary English
 * words ("Score", "Match", "Belt", "Tilt", "Regent", "Opus") are left
 * out on purpose: matching them would reject normal sentences.
 *
 * Matching is whole-word and case-insensitive, so "Amistar", "amistar"
 * and "AMISTAR 250 SC" are caught, but "Dithanes" inside another word
 * is not.
 */

const BRAND_NAMES = [
  // Fungicides
  'Amistar',
  'Nativo',
  'Cabrio',
  'Folicur',
  'Antracol',
  'Dithane',
  'Daconil',
  'Ridomil',
  'Manzate',
  'Bavistin',
  'Stratego',
  'Priaxor',
  'Prosaro',
  'Kocide',
  'Cuprofix',
  // Insecticides
  'Lannate',
  'Karate',
  'Cymbush',
  'Decis',
  'Prevathon',
  'Coragen',
  'Ampligo',
  'Voliam',
  'Lorsban',
  'Sevin',
  // Herbicides
  'Roundup',
  'Gramoxone',
] as const;

const BRAND_PATTERN = new RegExp(`\\b(${BRAND_NAMES.join('|')})\\b`, 'i');

/**
 * The first brand name found in `text`, as the author wrote it, or null
 * when the text is clean (or empty).
 */
export function findBrandName(text: string | null | undefined): string | null {
  if (!text) return null;
  return BRAND_PATTERN.exec(text)?.[1] ?? null;
}

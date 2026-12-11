/**
 * What the "Read Aloud" buttons say.
 *
 * Pure text helpers - no React, no speech engine - so they are easy to
 * reason about and test:
 *
 *   cleanForSpeech()      strips markdown, bullets, emojis, placeholders
 *   splitIntoChunks()     cuts long text into pieces a speech engine accepts
 *   buildScanSpeech()     Scan Result screen
 *   buildDiseaseInfoSpeech()  Disease detail screen (description, symptoms, conditions)
 *   buildTreatmentSpeech()    Disease detail screen (treatment, PPE, varieties)
 *
 * The build*Speech() functions take the SAME data and translation strings
 * the screens render (same splitDescription / toBullets, same
 * t.treatmentLevels.ppe), so what is heard always matches what is shown,
 * in whichever language is selected. Nothing here is a second copy of the
 * content.
 */

import type { Language, Translations } from '../i18n/translations';
import type { ConfidenceLevel, ControlLevel, Disease, DiseaseTreatment } from '../types';
import { CONTROL_LEVEL_STYLE } from '../constants/controlLevels';
import { varietiesFor } from '../data/resistantVarieties';
import { splitDescription, splitSentences, toBullets } from './diseaseText';

/**
 * Longest piece handed to the engine in one speak() call. Android refuses
 * text over TextToSpeech.getMaxSpeechInputLength() (4000), so stay well under.
 */
export const MAX_CHUNK_CHARS = 3000;

// ---------------------------------------------------------------------------
// Cleaning
// ---------------------------------------------------------------------------

/**
 * Emoji, pictographs, dingbats, arrows and box/shape symbols, plus the
 * invisible joiners that glue emojis together. Written as explicit ranges
 * (not \p{Extended_Pictographic}) so it is certain to parse on Hermes.
 */
const SYMBOLS =
  /[\u{1F000}-\u{1FAFF}\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{2460}-\u{24FF}\u{25A0}-\u{27BF}\u{2900}-\u{297F}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}\u{E0020}-\u{E007F}]/gu;

/** A list marker at the start of a line: "- ", "• ", "* ", "+ ", "– ", "· ". */
const BULLET_MARKER = /^\s*[-*+•·–—]+\s+/;

/** Anything that needs at least one real letter or digit to be worth saying. */
const HAS_WORD = /[A-Za-z0-9À-ɏ]/;

/**
 * Lines that are only a placeholder, or carry the "TO VERIFY" badge: the
 * CAO has not confirmed them, so they are never read out.
 */
const TO_VERIFY = /\bTO VERIFY\b/i;
const PLACEHOLDER_LINE =
  /^\W*(?:tbd|tba|n\/a|none yet|coming soon|placeholder|lorem ipsum.*|\[(?:placeholder|insert|todo)[^\]]*\])\W*$/i;

/** True when a line should be skipped as "not real content yet". */
function isPlaceholder(line: string): boolean {
  return TO_VERIFY.test(line) || PLACEHOLDER_LINE.test(line);
}

/**
 * Turns on-screen text into something a voice can read without saying
 * symbols out loud:
 *   - markdown: *italic* / **bold** asterisks (the italic scientific names),
 *     _emphasis_, `code`, # headings, > quotes, [links](url), bare URLs
 *   - list bullets, emojis, arrows, dingbats
 *   - " - " dashes (a pause, not "minus"), "a/b" slashes (said as two words)
 *   - TO VERIFY rows and other placeholder lines
 * Every remaining line ends in punctuation so the voice pauses between
 * bullets and headings. Returns "" when nothing readable is left.
 */
export function cleanForSpeech(text: string | null | undefined): string {
  if (!text) return '';

  const lines = text
    .replace(/\r\n?/g, '\n')
    .replace(/<\/?[a-z][^>]*>/gi, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/`+/g, '')
    .replace(SYMBOLS, ' ')
    .replace(/ /g, ' ')
    .split('\n')
    .map((raw) =>
      raw
        .replace(/^\s*#{1,6}\s+/, '')
        .replace(/^\s*>\s?/, '')
        .replace(BULLET_MARKER, '')
        // _emphasis_ / __strong__ around whole words (not snake_case).
        .replace(/(^|\s)_{1,2}([^_\n]+?)_{1,2}(?=\s|[.,;:!?)]|$)/g, '$1$2')
        // The asterisks that mark italic scientific names, and any stray ones.
        .replace(/\*+/g, '')
        // " - " / " – " / "—" is a pause. Hyphens inside words and ranges stay.
        .replace(/\s+[-–]\s+/g, ', ')
        .replace(/\s*—\s*/g, ', ')
        // "mancozeb/azoxystrobin" would be said "slash"; say it as two words.
        .replace(/(?<=[A-Za-z])\/(?=[A-Za-z])/g, ' ')
        .replace(/[ \t]+/g, ' ')
        .trim(),
    )
    .filter((line) => HAS_WORD.test(line) && !isPlaceholder(line))
    // A line with no closing punctuation gets a full stop, so the voice pauses.
    .map((line) => (/[.!?…:;,]$/.test(line) ? line : `${line}.`));

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Chunking
// ---------------------------------------------------------------------------

/** Cuts one over-long sentence at the last space before `max` (or at `max` if there is none). */
function hardSplit(piece: string, max: number): string[] {
  const out: string[] = [];
  let rest = piece;
  while (rest.length > max) {
    let cut = rest.lastIndexOf(' ', max);
    if (cut <= 0) cut = max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/**
 * Splits already-cleaned text into pieces of at most `max` characters,
 * breaking only between lines, then between sentences, and between words
 * only as a last resort - so a chunk never ends mid-sentence unless the
 * sentence alone is longer than `max`.
 */
export function splitIntoChunks(text: string, max: number = MAX_CHUNK_CHARS): string[] {
  const chunks: string[] = [];
  let current = '';

  const flush = () => {
    if (current.trim()) chunks.push(current.trim());
    current = '';
  };
  const add = (piece: string) => {
    const joined = current ? `${current}\n${piece}` : piece;
    if (joined.length <= max) {
      current = joined;
    } else {
      flush();
      current = piece;
    }
  };

  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    if (line.length <= max) {
      add(line);
      continue;
    }
    for (const sentence of splitSentences(line)) {
      for (const piece of sentence.length <= max ? [sentence] : hardSplit(sentence, max)) {
        add(piece);
      }
    }
  }
  flush();
  return chunks;
}

// ---------------------------------------------------------------------------
// Building what each screen says
// ---------------------------------------------------------------------------

type Part = string | null | undefined | false;

/** One part per line, blanks dropped. */
function lines(parts: Part[]): string {
  return parts.filter((part): part is string => !!part && part.trim() !== '').join('\n');
}

/** "FAVORABLE CONDITIONS" -> "Favorable conditions": the screens shout their headings in capitals; a voice should not. */
function sentenceCase(label: string): string {
  const lower = label.trim().toLowerCase();
  return lower.charAt(0).toUpperCase() + lower.slice(1);
}

/**
 * The AI's confidence as a whole-number percentage: 85.23 or 0.8523 both
 * become 85. A value up to 1 is taken as a fraction (the model's top class
 * is never below 25%, so a real "1%" cannot occur).
 */
export function toPercent(value: number): number {
  const v = Number.isFinite(value) ? value : 0;
  const percent = v > 0 && v <= 1 ? v * 100 : v;
  return Math.max(0, Math.min(100, Math.round(percent)));
}

/** Scan Result screen: disease name, confidence, short description. */
export function buildScanSpeech(args: {
  t: Translations;
  /** The common name shown as the title - never the scientific name. */
  name: string;
  confidence: number;
  confidenceLevel?: ConfidenceLevel;
  /** The description paragraph shown under the confidence box. */
  description: string | null;
}): string {
  const { t, name, confidence, confidenceLevel, description } = args;
  const level = confidenceLevel ? `, ${t.diagnosis.confidenceLevels[confidenceLevel]}` : '';
  return lines([
    name,
    `${sentenceCase(t.diagnosis.confidence)}: ${toPercent(confidence)} ${t.readAloud.percent}${level}`,
    description,
  ]);
}

/** Disease detail screen: name, description, symptoms, favorable conditions - in screen order. */
export function buildDiseaseInfoSpeech(disease: Disease, t: Translations): string {
  const { description, favorable } = splitDescription(disease.description);
  const symptoms = toBullets(disease.symptoms);
  return lines([
    disease.displayName,
    description,
    symptoms.length > 0 && lines([sentenceCase(t.diseaseDetail.symptoms), ...symptoms]),
    favorable.length > 0 && lines([sentenceCase(t.diseaseDetail.favorableConditions), ...favorable]),
  ]);
}

/** "Level 4, Chemical." */
function levelSpeech(t: Translations, level: ControlLevel): string {
  return `${t.treatmentLevels.level} ${CONTROL_LEVEL_STYLE[level].step}, ${t.treatmentLevels[level].label}`;
}

/** The protective-gear box that follows every chemical treatment (see PpeWarningBox). */
function ppeSpeech(t: Translations): string {
  const ppe = t.treatmentLevels.ppe;
  const gear = [
    ppe.gear.gloves,
    ppe.gear.mask,
    ppe.gear.longSleeves,
    ppe.gear.boots,
    ppe.gear.eyeProtection,
  ];
  return lines([
    sentenceCase(ppe.title),
    `${ppe.wearLabel} ${gear.join(', ')}`,
    ppe.washAfterUse,
    ppe.followLabel,
    ppe.noCocktail,
  ]);
}

/**
 * The resistant-variety table as sentences ("Pioneer P3645YR. Hybrid yellow
 * corn for ..."), not raw cells. With no rows nothing is said - the
 * "No varieties listed yet." placeholder is not read.
 */
function varietiesSpeech(t: Translations, language: Language, classLabel: string): string {
  const d = t.diseaseDetail;
  const rows = varietiesFor(classLabel);
  if (rows.length === 0) return '';
  return lines([
    d.resistantVarieties,
    ...rows.map((row) => `${row.name}. ${row.description[language]}`),
  ]);
}

/**
 * Disease detail screen: the whole treatment section - every level shown,
 * each treatment's text and how to apply it (active ingredients are in that
 * text), the PPE reminder after each chemical level, and the resistant
 * varieties ONLY while that dropdown is open.
 *
 * `groups` is the same level grouping the screen renders, and
 * `varietiesAfter` the index of the group the dropdown sits under (-1 when
 * the screen shows no dropdown).
 */
export function buildTreatmentSpeech(args: {
  t: Translations;
  /** The app language - picks the variety descriptions' language. */
  language: Language;
  disease: Disease;
  groups: DiseaseTreatment[][];
  varietiesAfter: number;
  varietiesOpen: boolean;
}): string {
  const { t, language, disease, groups, varietiesAfter, varietiesOpen } = args;
  const d = t.diseaseDetail;
  const heading = sentenceCase(d.treatment);

  if (disease.treatments.length === 0) return lines([heading, d.noTreatmentYet]);

  const parts: Part[] = [heading];
  groups.forEach((group, index) => {
    const level = group[0].controlLevel;
    if (level) parts.push(levelSpeech(t, level));
    for (const treatment of group) {
      parts.push(treatment.title, treatment.recommendationText);
      if (treatment.applicationMethod) parts.push(`${d.howToApply}${treatment.applicationMethod}`);
    }
    if (level === 'chemical') parts.push(ppeSpeech(t));
    if (varietiesOpen && index === varietiesAfter) {
      parts.push(varietiesSpeech(t, language, disease.classLabel));
    }
  });
  return lines(parts);
}

/**
 * Turns a string into italic / upright segments for scientific names.
 * Pure TypeScript with no React or React Native imports, so the exact
 * same file runs in the mobile app and the admin web (see the KEEP IN
 * SYNC note in constants/scientificNames.ts).
 *
 * Two ways a name becomes italic:
 *   1. It is wrapped in asterisks: "caused by *Puccinia polysora*".
 *      Stored strings use this form, e.g. a disease's scientific_name.
 *   2. It is in SCIENTIFIC_NAMES and appears in plain text. Whole word,
 *      case-sensitive, longest name first.
 *
 * Rank words (pv., f. sp., subsp., var., sp., spp.) are always upright,
 * even when they sit between two italic parts.
 */

import { SCIENTIFIC_NAMES } from '../constants/scientificNames';

export interface SciSegment {
  text: string;
  italic: boolean;
}

export interface FormatSciOptions {
  /**
   * Treat *text* as italic. Default true. Turn it off for free text
   * that people type (farmer remarks, CAO messages) so a stray "2*3"
   * does not start italicising.
   */
  markup?: boolean;
  /** Italicise names found in SCIENTIFIC_NAMES in plain text. Default true. */
  auto?: boolean;
  /**
   * The scientific name already displayed above this text on the same
   * screen (e.g. a disease's scientific_name). Mentions of that name in
   * this text are shortened to "C. zeae-maydis": full genus the first
   * time on a screen, abbreviation afterwards.
   */
  shownAbove?: string | null;
}

/** A rank word, with the whitespace around it, so the spaces stay upright too. */
const RANK_SPLIT = /(\s+(?:f\. sp\.|subsp\.|spp\.|sp\.|var\.|pv\.)(?=\s|$)\s*)/;

const BINOMIAL_START = /^([A-Z])[a-z]+(\s+[a-z])/;

/** "Cercospora zeae-maydis" -> "C. zeae-maydis". Anything that is not a binomial is returned as is. */
export function abbreviateGenus(name: string): string {
  return name.replace(BINOMIAL_START, '$1.$2');
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Every form we look for in plain text: full names and their abbreviations, longest first. */
const NAME_FORMS: string[] = (() => {
  const forms = new Set<string>();
  for (const name of SCIENTIFIC_NAMES) {
    forms.add(name);
    forms.add(abbreviateGenus(name));
  }
  return Array.from(forms).sort((a, b) => b.length - a.length);
})();

/** A name must not touch another word character or a hyphen on either side. */
const NAME_PATTERN_SOURCE =
  NAME_FORMS.length > 0
    ? `(?<![\\w-])(?:${NAME_FORMS.map(escapeRegExp).join('|')})(?![\\w-])`
    : null;

/** Appends a segment, merging it into the previous one when the styling matches. */
function push(out: SciSegment[], text: string, italic: boolean): void {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.italic === italic) last.text += text;
  else out.push({ text, italic });
}

/** The italic names inside `value`, e.g. "*Puccinia polysora*" -> {"Puccinia polysora"}. */
function namesShownIn(value: string): Set<string> {
  const names = new Set<string>();
  for (const segment of formatSciText(value)) {
    if (segment.italic) names.add(segment.text.trim());
  }
  return names;
}

/** Splits on *asterisks*. A stray unmatched asterisk stays a literal character. */
function splitMarkup(value: string): SciSegment[] {
  const positions: number[] = [];
  for (let i = 0; i < value.length; i += 1) {
    if (value[i] === '*') positions.push(i);
  }
  // An odd count means one asterisk has no partner: leave the last one as text.
  if (positions.length % 2 === 1) positions.pop();

  const parts: SciSegment[] = [];
  let italic = false;
  let from = 0;
  for (const position of positions) {
    parts.push({ text: value.slice(from, position), italic });
    italic = !italic;
    from = position + 1;
  }
  parts.push({ text: value.slice(from), italic });
  return parts;
}

export function formatSciText(value: string | null | undefined, options: FormatSciOptions = {}): SciSegment[] {
  if (!value) return [];
  const { markup = true, auto = true, shownAbove = null } = options;
  const shown = shownAbove ? namesShownIn(shownAbove) : null;
  const out: SciSegment[] = [];

  /** Italic text, with its rank words pulled out as upright text. */
  const pushItalic = (text: string): void => {
    const pieces = text.split(RANK_SPLIT);
    pieces.forEach((piece, index) => {
      if (index % 2 === 1) {
        push(out, piece, false); // a rank word
      } else if (piece.trim() === '') {
        push(out, piece, false); // just spaces: nothing to italicise
      } else {
        push(out, shown && shown.has(piece.trim()) ? abbreviateGenus(piece) : piece, true);
      }
    });
  };

  /** Plain text: italicise any known names in it. */
  const pushPlain = (text: string): void => {
    if (!auto || !NAME_PATTERN_SOURCE) {
      push(out, text, false);
      return;
    }
    const pattern = new RegExp(NAME_PATTERN_SOURCE, 'g');
    let from = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      push(out, text.slice(from, match.index), false);
      pushItalic(match[0]);
      from = match.index + match[0].length;
    }
    push(out, text.slice(from), false);
  };

  const parts: SciSegment[] = markup ? splitMarkup(value) : [{ text: value, italic: false }];
  for (const part of parts) {
    if (part.italic) pushItalic(part.text);
    else pushPlain(part.text);
  }
  return out;
}

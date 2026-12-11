/**
 * Helpers for reading a disease's text fields, shared by the Diagnosis
 * screen and the Disease detail screen so both show the same content.
 */

/** A piece that ends in a lone capital + period is a genus initial ("C."), not the end of a sentence. */
const ENDS_WITH_INITIAL = /(?:^|\s)[A-Z]\.$/;

/**
 * Splits prose into sentences at ". " - except right after a genus
 * initial, so "caused by C. zeae-maydis in warm weather." stays whole.
 */
export function splitSentences(text: string): string[] {
  const sentences: string[] = [];
  for (const piece of text.split(/(?<=\.)\s+/)) {
    const previous = sentences[sentences.length - 1];
    if (previous !== undefined && ENDS_WITH_INITIAL.test(previous) && /^[a-z]/.test(piece)) {
      sentences[sentences.length - 1] = `${previous} ${piece}`;
    } else {
      sentences.push(piece);
    }
  }
  return sentences;
}

/** Turns one blob of prose into individual bullet points. */
export function toBullets(text: string | null): string[] {
  if (!text) return [];
  return text
    .split('\n')
    .flatMap((line) => splitSentences(line))
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Favorable conditions and Impact are stored at the end of the description
 * as "Favorable conditions: ..." / "Kahimtang nga paborable sa sakit: ..."
 * and "Impact: ..." / "Epekto: ...". Favorable conditions is pulled out so
 * it can have its own heading; Impact is not shown.
 */
export function splitDescription(text: string | null): {
  description: string | null;
  favorable: string[];
} {
  if (!text) return { description: null, favorable: [] };
  const rest: string[] = [];
  let favorable: string[] = [];
  for (const paragraph of text.split(/\n{2,}/)) {
    const match = paragraph.match(
      /^(?:Favorable conditions|Kahimtang nga paborable sa sakit)\s*:\s*([\s\S]+)$/i,
    );
    if (match) favorable = match[1].split('\n').map((line) => line.trim()).filter(Boolean);
    else if (!/^(?:Impact|Epekto)\s*:/i.test(paragraph)) rest.push(paragraph);
  }
  return { description: rest.join('\n\n') || null, favorable };
}

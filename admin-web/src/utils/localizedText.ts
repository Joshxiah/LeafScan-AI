/**
 * Picks the text to show for one field in the chosen language.
 *
 * English is always the source. For Cebuano, a field with no Cebuano
 * text shows the English text instead - exactly what the mobile app
 * does - and says so (`fallback`), so the page can grey it out and
 * flag it. Nothing is ever translated here; only what an admin typed
 * is shown.
 */

import type { ContentLang } from '../hooks/useContentLanguage';

export interface LocalizedText {
  /** The text to display, or null when the field is empty in every language. */
  text: string | null;
  /** True when Cebuano was asked for but missing, so `text` is the English. */
  fallback: boolean;
}

const hasText = (value: string | null | undefined): value is string =>
  typeof value === 'string' && value.trim() !== '';

export function localizedText(
  english: string | null | undefined,
  cebuano: string | null | undefined,
  lang: ContentLang
): LocalizedText {
  if (lang === 'ceb') {
    if (hasText(cebuano)) return { text: cebuano, fallback: false };
    if (hasText(english)) return { text: english, fallback: true };
    return { text: null, fallback: false };
  }
  return { text: hasText(english) ? english : null, fallback: false };
}

/**
 * How much of a recommendation is translated: 'none' when it has English
 * text but not one Cebuano field, 'partial' when only some of its fields
 * are translated, 'complete' otherwise. A field that has no English
 * text does not need a translation.
 */
export function translationStatus(
  pairs: ReadonlyArray<readonly [string | null | undefined, string | null | undefined]>
): 'none' | 'partial' | 'complete' {
  const needed = pairs.filter(([english]) => hasText(english));
  const done = needed.filter(([, cebuano]) => hasText(cebuano));
  if (needed.length === 0 || done.length === needed.length) return 'complete';
  return done.length === 0 ? 'none' : 'partial';
}

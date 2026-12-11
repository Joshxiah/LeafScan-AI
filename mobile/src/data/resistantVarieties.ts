/**
 * Resistant-variety table shown in the "Resistant varieties" dropdown
 * on the Disease detail screen, under the Level 1 (prevention) card. One
 * table per disease, keyed by the model's class label - never rename
 * those keys. A disease with no rows shows no dropdown at all.
 *
 * RULES FOR EDITING
 *  - Only add a variety that comes from the reviewed content file
 *    (the content brief) or from the City Agriculture Office.
 *    Never invent a variety, a description or a source.
 *  - The table has three columns: Variety | Description | Source/Reference.
 *    `description` is free text in both app languages (English + Cebuano);
 *    `name` and `source` are proper nouns and are shown as written.
 *
 * The table is bundled with the app, so it works offline - but changing
 * it needs a new app build. Moving it to the database (so the CAO admin
 * platform can edit it) means replacing this file with an API call; the
 * row shape below is what such a table would store.
 */

export interface ResistantVariety {
  /** Variety name or NSIC registration code, exactly as the source gives it. */
  name: string;
  /** What the farmer reads next to the name, in both app languages. */
  description: { en: string; ceb: string };
  /** Who says so (shown in the Source/Reference column), e.g. "Pioneer", "NSIC". */
  source: string;
}

export const RESISTANT_VARIETIES: Record<string, ResistantVariety[]> = {
  northern_leaf_blight: [
    {
      name: 'Pioneer P3645YR',
      description: {
        en: 'Resistant to northern leaf blight, gray leaf spot and southern rust, according to Pioneer. Potential yield of 10–11 MT/ha.',
        ceb: 'Resistant sa northern leaf blight, gray leaf spot ug southern rust sumala sa Pioneer. 10–11 MT/ha ang potential yield.',
      },
      source: 'Pioneer',
    },
  ],
  southern_rust: [
    {
      name: 'Pioneer P3645YR',
      description: {
        en: 'Resistant to southern rust, gray leaf spot and northern leaf blight, according to Pioneer. Potential yield of 10–11 MT/ha.',
        ceb: 'Resistant sa southern rust, gray leaf spot ug northern leaf blight sumala sa Pioneer. 10–11 MT/ha ang potential yield.',
      },
      source: 'Pioneer',
    },
    {
      name: 'CW 1840',
      description: {
        en: 'Corn variety registered with the NSIC. Resistant to rust, according to the NSIC.',
        ceb: 'Corn variety nga rehistrado sa NSIC. Resistant sa rust sumala sa NSIC.',
      },
      source: 'NSIC',
    },
  ],
  gray_leaf_spot: [
    {
      name: 'Pioneer P3645YR',
      description: {
        en: 'Resistant to gray leaf spot, northern leaf blight and southern rust, according to Pioneer. Potential yield of 10–11 MT/ha.',
        ceb: 'Resistant sa gray leaf spot, northern leaf blight ug southern rust sumala sa Pioneer. 10–11 MT/ha ang potential yield.',
      },
      source: 'Pioneer',
    },
  ],
};

/** The rows for one disease class (empty for a class with no table). */
export function varietiesFor(classLabel: string): ResistantVariety[] {
  return RESISTANT_VARIETIES[classLabel] ?? [];
}

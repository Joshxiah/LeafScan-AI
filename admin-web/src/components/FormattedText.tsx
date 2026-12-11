import { Fragment } from 'react';

import { formatSciText, type FormatSciOptions } from '../utils/formatSciText';

export type FormattedTextProps = FormatSciOptions & {
  /** The text to show. Empty / null renders nothing. */
  value: string | null | undefined;
};

/**
 * Puts scientific names in italics, for any paragraph: descriptions,
 * symptoms, treatments, notes.
 *
 *   - "*Puccinia polysora*" - names wrapped in asterisks become <em>.
 *   - plain "Puccinia polysora" - names in constants/scientificNames.ts
 *     are found and italicised automatically.
 *   - rank words (pv., f. sp., spp., sp., var., subsp.) stay upright.
 *
 * It renders a fragment, so it drops straight into an existing element
 * (<p className="whitespace-pre-line ...">). Text is emitted as React
 * text nodes, never as HTML, so anything that looks like markup in the
 * data is escaped by React and cannot inject HTML.
 *
 * For free text people type (farmer remarks, CAO messages) pass
 * markup={false}, so a stray "2*3" is not read as italic markup.
 */
export function FormattedText({ value, markup, auto, shownAbove }: FormattedTextProps) {
  const segments = formatSciText(value, { markup, auto, shownAbove });
  if (segments.length === 0) return null;

  return (
    <>
      {segments.map((segment, index) =>
        segment.italic ? (
          <em key={index}>{segment.text}</em>
        ) : (
          <Fragment key={index}>{segment.text}</Fragment>
        ),
      )}
    </>
  );
}

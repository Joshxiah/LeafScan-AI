import { Text, TextProps } from 'react-native';

import { FormatSciOptions, formatSciText } from '../utils/formatSciText';

const ITALIC = { fontStyle: 'italic' } as const;

export type FormattedTextProps = TextProps &
  FormatSciOptions & {
    /** The text to show. Empty / null renders nothing. */
    value: string | null | undefined;
  };

/**
 * A <Text> that puts scientific names in italics, for any paragraph:
 * descriptions, symptoms, treatments, notes.
 *
 *   - "*Puccinia polysora*"  - names wrapped in asterisks are italic.
 *   - plain "Puccinia polysora" - names in constants/scientificNames.ts
 *     are found and italicised automatically.
 *   - rank words (pv., f. sp., spp., sp., var., subsp.) stay upright.
 *
 * It takes every normal Text prop (className, style, numberOfLines...),
 * and the italic parts inherit the surrounding font, size and colour.
 * Do NOT also put an `italic` class on it, or the whole text goes italic.
 *
 * For free text people type (farmer remarks, CAO messages) pass
 * markup={false}, so a stray "2*3" is not read as italic markup.
 */
export function FormattedText({
  value,
  markup,
  auto,
  shownAbove,
  ...textProps
}: FormattedTextProps) {
  const segments = formatSciText(value, { markup, auto, shownAbove });
  if (segments.length === 0) return null;

  return (
    <Text {...textProps}>
      {segments.map((segment, index) =>
        segment.italic ? (
          <Text key={index} style={ITALIC}>
            {segment.text}
          </Text>
        ) : (
          segment.text
        ),
      )}
    </Text>
  );
}

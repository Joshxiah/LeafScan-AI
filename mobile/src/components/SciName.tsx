import { FormattedText, FormattedTextProps } from './FormattedText';

/**
 * Shows a stored scientific-name string such as "*Cercospora zeae-maydis*":
 * the parts between asterisks are italic, everything else (rank words
 * like pv. / spp., the surrounding "(" ")") is upright.
 *
 * Use this for the scientific-name field itself. It reads only the
 * asterisks - for paragraphs, which should also find names that were
 * typed without asterisks, use <FormattedText>.
 *
 *   <Text>Corn (<SciName value="*Zea mays*" />)</Text>
 */
export function SciName(props: Omit<FormattedTextProps, 'auto' | 'markup'>) {
  return <FormattedText {...props} markup auto={false} />;
}

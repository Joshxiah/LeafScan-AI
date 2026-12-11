import { FormattedText, type FormattedTextProps } from './FormattedText';

/**
 * Shows a stored scientific-name string such as "*Cercospora zeae-maydis*":
 * the parts between asterisks become <em>, everything else (rank words
 * like pv. / spp., the surrounding "(" ")") stays upright.
 *
 * Use this for the scientific-name field itself. It reads only the
 * asterisks - for paragraphs, which should also find names that were
 * typed without asterisks, use <FormattedText>.
 *
 *   <p>(<SciName value={disease.scientificName} />)</p>
 */
export function SciName(props: Omit<FormattedTextProps, 'auto' | 'markup'>) {
  return <FormattedText {...props} markup auto={false} />;
}

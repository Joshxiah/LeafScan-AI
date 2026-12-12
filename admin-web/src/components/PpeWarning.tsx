/**
 * Safety box shown under every chemical-level (Level 4) treatment, so a
 * pesticide is never presented without its protective gear.
 *
 * The same box appears in the mobile app (src/components/PpeWarningBox.tsx),
 * where it is translated. Keep the wording here in step with `ppe` in
 * mobile/src/i18n/translations.ts - the Cebuano text below is copied
 * from there, so the CAO sees what the farmer sees.
 */

import type { ContentLang } from '../hooks/useContentLanguage';

const TEXT = {
  en: {
    title: 'Warning: poisonous - wear protective gear',
    wear: 'Wear: ',
    gear: ['Gloves', 'Face mask', 'Long sleeves', 'Boots', 'Eye protection (goggles)'],
    wash: 'Wash your hands, body and clothes after use.',
    label: 'Follow the product label.',
    noMix: 'Do not mix different pesticides together (no cocktails).',
  },
  ceb: {
    title: 'Pag-amping: peligroso - isuot ang pangprotektar',
    wear: 'Isuot: ',
    gear: ['Guwantes', 'Mask', 'Taas nga manggas', 'Botas', 'Panalipod sa mata (goggles)'],
    wash: 'Hugasi ang imong kamot, lawas, ug sinina human sa paggamit.',
    label: 'Sunda ang label sa produkto.',
    noMix: 'Ayaw isagol ang lain-laing kemikal (bawal ang cocktail).',
  },
} as const;

export function PpeWarning({ lang = 'en' }: { lang?: ContentLang }) {
  const text = TEXT[lang];
  return (
    <div
      role="note"
      className="mt-2 rounded-lg border-2 border-red-300 bg-red-50 px-3 py-2 text-xs text-red-900"
    >
      <p className="font-bold uppercase tracking-wide">⚠ {text.title}</p>
      <p className="mt-1">
        <span className="font-semibold">{text.wear}</span>
        {text.gear.join(' · ')}
      </p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        <li>{text.wash}</li>
        <li>{text.label}</li>
        <li className="font-semibold">{text.noMix}</li>
      </ul>
    </div>
  );
}

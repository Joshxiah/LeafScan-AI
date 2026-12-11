/**
 * Safety box shown under every chemical-level (Level 4) treatment, so a
 * pesticide is never presented without its protective gear.
 *
 * The same box appears in the mobile app (src/components/PpeWarningBox.tsx),
 * where it is translated. Keep the wording here in step with `ppe` in
 * mobile/src/i18n/translations.ts. The admin platform itself is English
 * only, so there is only the English text here.
 */

const GEAR = ['Gloves', 'Face mask', 'Long sleeves', 'Boots', 'Eye protection (goggles)'];

export function PpeWarning() {
  return (
    <div
      role="note"
      className="mt-2 rounded-lg border-2 border-red-300 bg-red-50 px-3 py-2 text-xs text-red-900"
    >
      <p className="font-bold uppercase tracking-wide">⚠ Warning: poisonous - wear protective gear</p>
      <p className="mt-1">
        <span className="font-semibold">Wear: </span>
        {GEAR.join(' · ')}
      </p>
      <ul className="mt-1 list-disc space-y-0.5 pl-4">
        <li>Wash your hands, body and clothes after use.</li>
        <li>Follow the product label.</li>
        <li className="font-semibold">Do not mix different pesticides together (no cocktails).</li>
      </ul>
    </div>
  );
}

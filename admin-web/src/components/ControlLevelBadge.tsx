/**
 * Colour-coded pill showing which IPM level a treatment belongs to. The
 * level is the same in both languages; only its name is translated
 * ("Level 4 · Chemical" / "Lebel 4 · Kemikal").
 */

import { CONTROL_LEVEL_BY_KEY } from '../constants/controlLevels';
import type { ContentLang } from '../hooks/useContentLanguage';
import type { ControlLevel } from '../types';

export function ControlLevelBadge({
  level,
  lang = 'en',
}: {
  level: ControlLevel | null;
  lang?: ContentLang;
}) {
  if (!level) return null;
  const info = CONTROL_LEVEL_BY_KEY[level];

  return (
    <span
      className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
      style={{ backgroundColor: info.tint, color: info.color }}
      title={lang === 'ceb' ? info.whenCeb : info.when}
    >
      {lang === 'ceb' ? 'Lebel' : 'Level'} {info.step} · {lang === 'ceb' ? info.labelCeb : info.label}
    </span>
  );
}

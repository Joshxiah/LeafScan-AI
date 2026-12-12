/**
 * English / Cebuano switch for the content shown on a page. The choice
 * is saved and shared with every other page that has this toggle
 * (see hooks/useContentLanguage.ts).
 */

import { useContentLanguage, type ContentLang } from '../hooks/useContentLanguage';

const OPTIONS: { lang: ContentLang; label: string }[] = [
  { lang: 'en', label: 'English' },
  { lang: 'ceb', label: 'Cebuano' },
];

export function LanguageToggle() {
  const [lang, setLang] = useContentLanguage();

  return (
    <div
      role="group"
      aria-label="Content language"
      className="inline-flex overflow-hidden rounded-lg border border-gray-200 bg-white text-sm"
    >
      {OPTIONS.map((option) => (
        <button
          key={option.lang}
          type="button"
          aria-pressed={lang === option.lang}
          onClick={() => setLang(option.lang)}
          className={`px-3 py-1.5 font-medium transition-colors ${
            lang === option.lang
              ? 'bg-leaf-600 text-white'
              : 'text-gray-600 hover:bg-gray-50'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

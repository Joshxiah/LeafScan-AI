/**
 * Which language the admin is reading treatment / disease CONTENT in
 * (English or Cebuano) - one saved choice shared by every page that has
 * the English / Cebuano toggle (Diseases, Recommendations).
 *
 * Saved in localStorage, so it survives a reload and moving between
 * pages, and kept in step across components (and browser tabs) with
 * useSyncExternalStore. This is only about the content the farmers
 * read; the admin screens themselves (buttons, menus) stay in English.
 */

import { useSyncExternalStore } from 'react';

export type ContentLang = 'en' | 'ceb';

const STORAGE_KEY = 'leafscan_admin_content_lang';

const listeners = new Set<() => void>();

function readLang(): ContentLang {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'ceb' ? 'ceb' : 'en';
  } catch {
    // Storage blocked (private mode): fall back to English.
    return 'en';
  }
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) onChange();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onStorage);
  };
}

export function setContentLang(lang: ContentLang): void {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Not saved, but the toggle still works until the next reload.
  }
  listeners.forEach((listener) => listener());
}

/** [current language, setter] - the setter saves the choice for every page. */
export function useContentLanguage(): [ContentLang, (lang: ContentLang) => void] {
  const lang = useSyncExternalStore(subscribe, readLang, () => 'en' as ContentLang);
  return [lang, setContentLang];
}

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { en } from './locales/en';

/**
 * Site translations (i18next + react-i18next).
 *
 * Every language lives in `locales/<code>/`, one JSON file per area of the site, merged in `locales/<code>/index.ts`.
 * English is the source language: keys are typed from it (see `i18next.d.ts`), and any key missing in another
 * language falls back to English. To add a language:
 *   1. copy `locales/en/` to `locales/<code>/` and translate the values (keep the keys, `{{placeholders}}` and the
 *      `_one` / `_other` plural suffixes; languages with more plural forms add `_few`, `_many`, ...);
 *   2. add it to `LANGUAGES` below.
 * The language picker in the account menu shows up by itself once there is more than one language.
 */
export const LANGUAGES = {
  en: { label: 'English', resources: en },
} as const;

export type Language = keyof typeof LANGUAGES;
const STORAGE_KEY = 'lang';

function initialLanguage(): Language {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved && saved in LANGUAGES) return saved as Language;
  for (const l of navigator.languages ?? [navigator.language]) {
    const code = l.toLowerCase();
    const match = (Object.keys(LANGUAGES) as Language[]).find((k) => code === k.toLowerCase() || code.startsWith(k.toLowerCase() + '-'));
    if (match) return match;
  }
  return 'en';
}

void i18n.use(initReactI18next).init({
  resources: Object.fromEntries(Object.entries(LANGUAGES).map(([code, l]) => [code, { translation: l.resources }])),
  lng: initialLanguage(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false }, // React already escapes
  returnNull: false,
});

const syncHtmlLang = () => document.documentElement.setAttribute('lang', i18n.language);
syncHtmlLang();
i18n.on('languageChanged', syncHtmlLang);

export function setLanguage(lang: Language) {
  localStorage.setItem(STORAGE_KEY, lang);
  void i18n.changeLanguage(lang);
}

/** Current language as a BCP 47 tag, for Intl (dates, numbers). */
export const locale = () => i18n.language || 'en';

export default i18n;

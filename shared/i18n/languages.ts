/**
 * Interface languages. `label` is the language's own name (how its speakers look for it).
 * Adding one: its file in src/i18n/locales/<code>/common.json (same keys as English, which the
 * tests check) and its entry here. Documentation exists in Spanish and English; other languages
 * show it in English.
 */
export const LANGUAGES = [
  { code: 'es', label: 'Español', dir: 'ltr' },
  { code: 'en', label: 'English', dir: 'ltr' },
  { code: 'ca', label: 'Català', dir: 'ltr' },
  { code: 'eu', label: 'Euskara', dir: 'ltr' },
  { code: 'gl', label: 'Galego', dir: 'ltr' },
  { code: 'fr', label: 'Français', dir: 'ltr' },
  { code: 'it', label: 'Italiano', dir: 'ltr' },
  { code: 'de', label: 'Deutsch', dir: 'ltr' },
  { code: 'ru', label: 'Русский', dir: 'ltr' },
  { code: 'hi', label: 'हिन्दी', dir: 'ltr' },
  { code: 'ar', label: 'العربية', dir: 'rtl' },
  { code: 'zh', label: '简体中文', dir: 'ltr' },
  { code: 'ja', label: '日本語', dir: 'ltr' },
] as const

export type LanguageCode = (typeof LANGUAGES)[number]['code']

export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code) as [LanguageCode, ...LanguageCode[]]

/** Writing direction of a language (Arabic is right to left). */
export const languageDir = (code: string): 'ltr' | 'rtl' => LANGUAGES.find((l) => l.code === code)?.dir ?? 'ltr'

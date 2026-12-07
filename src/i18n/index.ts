import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import ar from './locales/ar/common.json'
import ca from './locales/ca/common.json'
import de from './locales/de/common.json'
import en from './locales/en/common.json'
import es from './locales/es/common.json'
import eu from './locales/eu/common.json'
import fr from './locales/fr/common.json'
import gl from './locales/gl/common.json'
import hi from './locales/hi/common.json'
import it from './locales/it/common.json'
import ja from './locales/ja/common.json'
import ru from './locales/ru/common.json'
import zh from './locales/zh/common.json'

/** One file per language (shared/i18n/languages.ts lists them); English fills any gap. */
const LOCALES = { es, en, ca, eu, gl, fr, it, de, ru, hi, ar, zh, ja }

if (!i18n.isInitialized) {
  void i18n.use(initReactI18next).init({
    resources: Object.fromEntries(Object.entries(LOCALES).map(([lng, common]) => [lng, { common }])),
    lng: 'es',
    fallbackLng: 'en',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    // Resources are bundled: initialise synchronously so t() works at module load (e.g. starter scene names).
    initAsync: false,
  })
}

export default i18n

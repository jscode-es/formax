import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from './locales/en/common.json'
import es from './locales/es/common.json'

if (!i18n.isInitialized) {
  void i18n.use(initReactI18next).init({
    resources: { es: { common: es }, en: { common: en } },
    lng: 'es',
    fallbackLng: 'en',
    defaultNS: 'common',
    interpolation: { escapeValue: false },
    // Resources are bundled: initialise synchronously so t() works at module load (e.g. starter scene names).
    initAsync: false,
  })
}

export default i18n

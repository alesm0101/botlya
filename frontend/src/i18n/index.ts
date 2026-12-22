import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'

import en from './locales/en.json'
import es from './locales/es.json'

/** Languages the UI ships (same list as the backend's LANGUAGES, which
 *  also decides the email language). Labels are native names. */
export const UI_LANGUAGES = [
  { code: 'es', label: 'Español' },
  { code: 'en', label: 'English' },
] as const

/** Switch the UI language in this browser (remembered across reloads). */
export function setUiLanguage(code: string) {
  void i18n.changeLanguage(code)
  localStorage.setItem('ui_locale', code)
}

function detectLanguage(): string {
  const stored = localStorage.getItem('ui_locale')
  if (stored && UI_LANGUAGES.some((l) => l.code === stored)) return stored
  return navigator.language.startsWith('es') ? 'es' : 'en'
}

i18n.use(initReactI18next).init({
  resources: {
    en: { translation: en },
    es: { translation: es },
  },
  lng: detectLanguage(),
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
})

export default i18n

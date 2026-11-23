import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import fr from './locales/fr.json'
import en from './locales/en.json'

// French is the product default locale, English is fully supported (klnda-spec.md §4).
void i18n.use(initReactI18next).init({
  resources: {
    fr: { translation: fr },
    en: { translation: en },
  },
  lng: 'fr',
  fallbackLng: 'fr',
  interpolation: { escapeValue: false },
})

/**
 * Keeps <html lang> on the language the page is in. Screen readers pick their voice and
 * pronunciation from it (WCAG 3.1.1), and the static index.html can only state the default.
 */
export function syncDocumentLanguage(language: string, root: HTMLElement = document.documentElement): void {
  root.lang = language.startsWith('en') ? 'en' : 'fr'
}

if (typeof document !== 'undefined') {
  syncDocumentLanguage(i18n.language ?? 'fr')
  i18n.on('languageChanged', (language) => syncDocumentLanguage(language))
}

export default i18n

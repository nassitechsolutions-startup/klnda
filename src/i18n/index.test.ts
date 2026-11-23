import { afterEach, describe, expect, it } from 'vitest'
import i18n, { syncDocumentLanguage } from './index'

// WCAG 3.1.1: <html lang> must name the language the page is in, so a screen reader reads French
// as French. index.html can only state the default; switching to English must follow.
describe('the document language', () => {
  afterEach(async () => {
    await i18n.changeLanguage('fr')
  })

  it('starts in French', () => {
    expect(document.documentElement.lang).toBe('fr')
  })

  it('follows a switch to English and back', async () => {
    await i18n.changeLanguage('en')
    expect(document.documentElement.lang).toBe('en')
    await i18n.changeLanguage('fr')
    expect(document.documentElement.lang).toBe('fr')
  })

  it('maps regional variants to the two supported languages', () => {
    const root = document.createElement('html')
    syncDocumentLanguage('en-GB', root)
    expect(root.lang).toBe('en')
    syncDocumentLanguage('fr-CM', root)
    expect(root.lang).toBe('fr')
  })
})

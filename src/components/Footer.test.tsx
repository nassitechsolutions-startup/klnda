import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import '../i18n'
import i18n from '../i18n'
import type { PublicSettings } from '@/lib/settingsApi'
import { PublicSettingsContext } from '@/providers/PublicSettingsContext'
import { Footer } from './Footer'

function renderWith(socials: PublicSettings['socials'] | undefined) {
  const settings = { socials } as PublicSettings
  return render(
    <PublicSettingsContext.Provider value={{ settings, loading: false, failed: false, reload: async () => undefined }}>
      <Footer />
    </PublicSettingsContext.Provider>,
  )
}

const NONE = { facebook: null, instagram: null, tiktok: null, linkedin: null, youtube: null, x: null, whatsapp: null }

describe('Footer social links', () => {
  it('shows only the networks set in the back-office', async () => {
    await i18n.changeLanguage('fr')
    renderWith({ ...NONE, facebook: 'https://facebook.com/klnda', whatsapp: 'https://wa.me/237690000000' })

    expect(screen.getByRole('link', { name: 'klnda sur Facebook' })).toHaveAttribute('href', 'https://facebook.com/klnda')
    expect(screen.getByRole('link', { name: 'klnda sur WhatsApp' })).toHaveAttribute('href', 'https://wa.me/237690000000')
    expect(screen.queryByRole('link', { name: /klnda sur Instagram/ })).not.toBeInTheDocument()
  })

  // Placeholder accounts used to be hardcoded: no link at all is better than a dead one.
  it('shows no social link when none is set, or without settings', async () => {
    await i18n.changeLanguage('fr')
    const { unmount } = renderWith(NONE)
    expect(screen.queryByRole('link', { name: /klnda sur/ })).not.toBeInTheDocument()
    unmount()
    render(<Footer />)
    expect(screen.queryByRole('link', { name: /klnda sur/ })).not.toBeInTheDocument()
  })

  // The API refuses these; the footer must not render one even if it ever received it.
  it('never renders a link that is not https://', async () => {
    await i18n.changeLanguage('fr')
    renderWith({ ...NONE, facebook: 'javascript:alert(1)', x: 'http://x.com/klnda' })
    expect(screen.queryByRole('link', { name: /klnda sur/ })).not.toBeInTheDocument()
  })

  it('opens the network in a new tab without giving it this page', async () => {
    await i18n.changeLanguage('en')
    renderWith({ ...NONE, youtube: 'https://youtube.com/@klnda' })
    const link = screen.getByRole('link', { name: 'klnda on YouTube' })
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    await i18n.changeLanguage('fr')
  })
})

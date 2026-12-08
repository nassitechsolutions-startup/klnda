import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import '../../../i18n'
import i18n from '../../../i18n'
import type { BusinessCategory } from '@/lib/categoriesApi'
import { Categories } from './Categories'

const HAIR: BusinessCategory = { id: 1, slug: 'coiffure-tresses', nameFr: 'Coiffure & tresses', nameEn: 'Hair & braids', icon: 'scissors', imageUrl: null, businessCount: 3 }

describe('landing Categories', () => {
  it('shows the real catalog, its real count, and links to its search by slug', async () => {
    await i18n.changeLanguage('fr')
    render(<Categories categories={[HAIR]} />)

    const card = screen.getByRole('link', { name: /Coiffure & tresses/ })
    expect(card).toHaveAttribute('href', '/recherche?categorie=coiffure-tresses')
    expect(card).toHaveTextContent('entreprises')
  })

  // The cards used to say "214 salons" whatever the truth.
  it('shows no count for a category nobody offers yet', async () => {
    await i18n.changeLanguage('fr')
    render(<Categories categories={[{ ...HAIR, businessCount: 0 }]} />)
    expect(screen.getByRole('link', { name: /Coiffure & tresses/ })).not.toHaveTextContent('entreprise')
  })

  it('uses the photo the admin set', async () => {
    await i18n.changeLanguage('fr')
    const { container } = render(<Categories categories={[{ ...HAIR, imageUrl: 'https://media.klnda.cm/categories/1/photo.jpg' }]} />)
    expect(container.innerHTML).toContain('https://media.klnda.cm/categories/1/photo.jpg')
  })

  it('speaks English', async () => {
    await i18n.changeLanguage('en')
    render(<Categories categories={[{ ...HAIR, businessCount: 1 }]} />)
    expect(screen.getByRole('link', { name: /Hair & braids/ })).toHaveTextContent('business')
    await i18n.changeLanguage('fr')
  })

  it('renders nothing without categories', () => {
    const { container } = render(<Categories categories={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})

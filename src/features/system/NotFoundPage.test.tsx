import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import '../../i18n'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { NotFoundPage } from './NotFoundPage'

function renderAt(path: string) {
  return render(
    <ThemeProvider>
      <MemoryRouter initialEntries={[path]}>
        <NotFoundPage />
      </MemoryRouter>
    </ThemeProvider>,
  )
}

describe('NotFoundPage', () => {
  it('shows the 404 badge, code and copy from the mockup', () => {
    renderAt('/page-introuvable')

    expect(screen.getByText('Erreur 404')).toBeInTheDocument()
    expect(screen.getByText('404')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: "Cette page n'existe pas." })).toBeInTheDocument()
    expect(screen.getByText(/Le lien est peut-être incomplet/)).toBeInTheDocument()
  })

  // spec §13.4 asks for a technical reference on the 404 page. Echoing the real path is what
  // makes it useful: a truncated or mistyped link is visible, and a support message can quote it.
  it('echoes the requested path in the technical reference', () => {
    renderAt('/pro/ecran-inexistant')

    expect(screen.getByText('Référence : 404 · /pro/ecran-inexistant')).toBeInTheDocument()
  })

  it('offers the two documented ways out and nothing else', () => {
    renderAt('/nope')

    expect(screen.getByRole('link', { name: "Retour à l'accueil" })).toHaveAttribute('href', '/')
    expect(screen.getByRole('link', { name: "Centre d'aide" })).toHaveAttribute('href', '/aide-entreprises')
    expect(screen.getAllByRole('link')).toHaveLength(2)
  })

  // The reference is diagnostic text, not navigation. Rendering a mistyped path as a link would
  // invite a second click straight back into the same 404.
  it('does not turn the echoed path into a link', () => {
    renderAt('/pro/ecran-inexistant')

    expect(screen.queryByRole('link', { name: /Référence/ })).not.toBeInTheDocument()
  })
})

import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import '../i18n'
import { ThemeProvider } from '../providers/ThemeProvider'
import { SpaceLayout } from './SpaceLayout'

function renderSpace(onLogout = vi.fn()) {
  render(
    <ThemeProvider>
      <MemoryRouter initialEntries={['/pro/demandes']}>
        <Routes>
          <Route
            path="*"
            element={
              <SpaceLayout
                badge="Pro"
                navTour="pro-nav"
                navItems={[
                  { to: '/pro/vue-ensemble', icon: 'layout-dashboard', label: "Vue d'ensemble" },
                  { to: '/pro/demandes', icon: 'inbox', label: 'Demandes', count: 3 },
                  { to: '/pro/services', icon: 'sparkles', label: 'Services' },
                ]}
                footerLink={{ to: '/aide-entreprises', icon: 'life-buoy', label: 'Aide entreprises' }}
                userName="Chantal Mballa"
                logoutLabel="Déconnexion"
                onLogout={onLogout}
              >
                <p>Contenu de la page</p>
              </SpaceLayout>
            }
          />
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  )
  return { onLogout }
}

describe('SpaceLayout', () => {
  it('names the current page in the phone bar', () => {
    renderSpace()
    expect(screen.getByRole('banner')).toHaveTextContent('Demandes')
    expect(screen.getByText('Contenu de la page')).toBeInTheDocument()
  })

  // The defect this replaces: below 1024 px the side menu was hidden and nothing took its place.
  it('opens a menu holding every destination, the preferences and the logout', async () => {
    const user = userEvent.setup()
    renderSpace()

    await user.click(screen.getByRole('button', { name: 'Menu' }))

    const drawer = screen.getByRole('dialog')
    expect(within(drawer).getByRole('link', { name: "Vue d'ensemble" })).toHaveAttribute('href', '/pro/vue-ensemble')
    expect(within(drawer).getByRole('link', { name: /Demandes/ })).toHaveTextContent('3')
    expect(within(drawer).getByRole('link', { name: 'Services' })).toBeInTheDocument()
    expect(within(drawer).getByRole('link', { name: 'Aide entreprises' })).toBeInTheDocument()
    expect(within(drawer).getByRole('button', { name: 'FR' })).toBeInTheDocument()
    expect(within(drawer).getByRole('button', { name: 'Déconnexion' })).toBeInTheDocument()
  })

  it('closes the menu once a destination is chosen', async () => {
    const user = userEvent.setup()
    renderSpace()

    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'Services' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('banner')).toHaveTextContent('Services')
  })

  it('logs out from the menu', async () => {
    const user = userEvent.setup()
    const { onLogout } = renderSpace()

    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Déconnexion' }))

    expect(onLogout).toHaveBeenCalledOnce()
  })

  it('closes with the close button', async () => {
    const user = userEvent.setup()
    renderSpace()

    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(screen.getByRole('button', { name: 'Fermer le menu' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  // Review finding: choosing the page already shown changes no path and left the drawer open.
  it('closes the menu when the current page is chosen again', async () => {
    const user = userEvent.setup()
    renderSpace()

    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('link', { name: /Demandes/ }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

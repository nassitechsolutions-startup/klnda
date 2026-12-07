import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../i18n'
import { mockApi, emptyResponse } from '@/test/apiMock'
import { SessionContext, type SessionContextValue } from '@/providers/SessionContext'
import type { Space } from '@/lib/spaceHome'
import { spaceGate } from './SpaceGate'

afterEach(() => vi.unstubAllGlobals())

function Page({ space }: { space: Space }) {
  const location = useLocation()
  return (
    <SessionContext.Consumer>
      {(session) => spaceGate(space, session as SessionContextValue, location.pathname) ?? <p>Contenu protégé</p>}
    </SessionContext.Consumer>
  )
}

function renderAt(path: string, space: Space, user: SessionContextValue['user'], signOut = vi.fn()) {
  render(
    <SessionContext.Provider value={{ user, loading: false, refresh: async () => user, signOut }}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={path} element={<Page space={space} />} />
          <Route path="/connexion" element={<p>Page de connexion</p>} />
          <Route path="/pro" element={<p>Espace pro</p>} />
          <Route path="/onboarding-entreprise" element={<p>Onboarding</p>} />
          <Route path="/mes-rendez-vous" element={<p>Mes rendez-vous</p>} />
          <Route path="/admin/changement-mot-de-passe" element={<p>Changement du mot de passe</p>} />
        </Routes>
      </MemoryRouter>
    </SessionContext.Provider>,
  )
  return { signOut }
}

const client = { id: 'c', role: 'client', fullName: 'Aïcha', email: 'aicha@klnda.cm', phoneVerifiedAt: 'x', hasBusiness: false }
const pro = { id: 'p', role: 'business_owner', fullName: 'Chantal', email: 'chantal@eclat.cm', phoneVerifiedAt: null, hasBusiness: true }
const newPro = { ...pro, hasBusiness: false }

describe('spaceGate', () => {
  it('shows the page to the account it belongs to', () => {
    renderAt('/pro/services', 'pro', pro)
    expect(screen.getByText('Contenu protégé')).toBeInTheDocument()
  })

  it('sends a visitor to the login page', () => {
    renderAt('/pro/services', 'pro', null)
    expect(screen.getByText('Page de connexion')).toBeInTheDocument()
  })

  // Before: "Cette page est réservée aux comptes professionnels." and nothing else.
  it('tells a client on the espace pro which account they are using, with a way to their space', async () => {
    renderAt('/pro/services', 'pro', client)

    expect(screen.getByText('Cette page est réservée aux comptes professionnels.')).toBeInTheDocument()
    expect(screen.getByText('Vous êtes connecté avec le compte aicha@klnda.cm.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Aller à mon espace' })).toHaveAttribute('href', '/mes-rendez-vous')
  })

  it('lets the wrong account sign out to switch accounts', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', mockApi({ '/api/auth/logout': () => emptyResponse() }))
    const { signOut } = renderAt('/pro/services', 'pro', client)

    await user.click(screen.getByRole('button', { name: 'Changer de compte' }))

    expect(signOut).toHaveBeenCalledOnce()
    expect(await screen.findByText('Page de connexion')).toBeInTheDocument()
  })

  // Before: sent to an espace pro where every request answered 404.
  it('sends a business owner whose onboarding was never sent to the onboarding', () => {
    renderAt('/pro/services', 'pro', newPro)
    expect(screen.getByText('Onboarding')).toBeInTheDocument()
  })

  it('sends a business owner who already has a business from the onboarding to the espace pro', () => {
    renderAt('/onboarding-entreprise', 'onboarding', pro)
    expect(screen.getByText('Espace pro')).toBeInTheDocument()
  })

  it('tells the owner of a banned business so, with a way to the support', () => {
    renderAt('/pro/services', 'pro', { ...pro, hasBusiness: false, businessBanned: true })

    expect(screen.getByText('Votre entreprise a été retirée de la plateforme.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Contacter le support' })).toHaveAttribute('href', '/contact')
  })

  it('sends an admin on a temporary password to the change page', () => {
    renderAt('/admin/entreprises', 'admin', { id: 'a', role: 'admin', fullName: 'A', email: 'a@klnda.cm', phoneVerifiedAt: null, mustChangePassword: true })
    expect(screen.getByText('Changement du mot de passe')).toBeInTheDocument()
  })

  // Review finding: a logout the server never confirmed showed the login page while the old session
  // stayed alive.
  it('keeps the person where they are, and says so, when the logout is not confirmed', async () => {
    const user = userEvent.setup()
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))))
    const { signOut } = renderAt('/pro/services', 'pro', client)

    await user.click(screen.getByRole('button', { name: 'Changer de compte' }))

    expect(await screen.findByText(/La déconnexion n'a pas abouti/)).toBeInTheDocument()
    expect(signOut).not.toHaveBeenCalled()
    expect(screen.queryByText('Page de connexion')).not.toBeInTheDocument()
  })
})

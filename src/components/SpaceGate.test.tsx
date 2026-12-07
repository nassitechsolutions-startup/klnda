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
})

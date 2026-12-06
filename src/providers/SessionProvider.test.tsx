import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useContext } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../i18n'
import { PageLoading } from '@/components/PageLoading'
import { jsonResponse } from '@/test/apiMock'
import { SessionContext } from './SessionContext'
import { SessionProvider } from './SessionProvider'

const ME = { id: 'u1', role: 'business_owner', fullName: 'Chantal Mballa', email: 'c@s.cm', phoneVerifiedAt: null }

/** What a page that needs a session does: wait, retry, or decide. */
function Probe() {
  const session = useContext(SessionContext)
  if (!session || session.loading || session.unreachable) return <PageLoading />
  return <p>{session.user ? `connecté : ${session.user.fullName}` : 'déconnecté'}</p>
}

function renderWith(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetchMock)
  return render(
    <SessionProvider retryDelaysMs={[0, 0]}>
      <Probe />
    </SessionProvider>,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('SessionProvider', () => {
  // The defect: one dropped request on a slow connection read as "signed out".
  it('retries a request that got no answer, and keeps the person signed in', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(jsonResponse(200, ME))
    renderWith(fetchMock)

    expect(await screen.findByText('connecté : Chantal Mballa')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('treats a server error as no answer, not as signed out', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(500, { error: { code: 'INTERNAL_ERROR' } }))
      .mockResolvedValueOnce(jsonResponse(200, ME))
    renderWith(fetchMock)

    expect(await screen.findByText('connecté : Chantal Mballa')).toBeInTheDocument()
  })

  it('signs out only when the server says there is no session, without retrying', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(401, { error: { code: 'UNAUTHENTICATED' } }))
    renderWith(fetchMock)

    expect(await screen.findByText('déconnecté')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('after the last attempt, offers to try again instead of signing out', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    renderWith(fetchMock)

    expect(await screen.findByText('Connexion au serveur impossible')).toBeInTheDocument()
    expect(screen.queryByText('déconnecté')).not.toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(3)

    fetchMock.mockResolvedValue(jsonResponse(200, ME))
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))

    await waitFor(() => expect(screen.getByText('connecté : Chantal Mballa')).toBeInTheDocument())
  })
})

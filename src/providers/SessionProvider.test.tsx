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

  // Review finding: a rate limit (429, answered as BAD_REQUEST) used to clear the user.
  it('does not sign out on a refusal that is not about the session (rate limit)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(429, { error: { code: 'BAD_REQUEST' } }))
    renderWith(fetchMock)

    expect(await screen.findByText('Connexion au serveur impossible')).toBeInTheDocument()
    expect(screen.queryByText('déconnecté')).not.toBeInTheDocument()
  })

  it('forgets the session at once on sign-out, without asking the server again', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, ME))
    vi.stubGlobal('fetch', fetchMock)
    function SignOut() {
      const session = useContext(SessionContext)
      return <button onClick={() => session?.signOut?.()}>sortir</button>
    }
    render(
      <SessionProvider retryDelaysMs={[0, 0]}>
        <Probe />
        <SignOut />
      </SessionProvider>,
    )
    await screen.findByText('connecté : Chantal Mballa')
    const calls = fetchMock.mock.calls.length

    await user.click(screen.getByRole('button', { name: 'sortir' }))

    expect(screen.getByText('déconnecté')).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledTimes(calls)
  })

  // Review finding: a slow first check still retrying must not overwrite a newer, successful one.
  it('ignores an older check that answers after a newer one', async () => {
    let releaseFirst: (r: Response) => void = () => undefined
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => (releaseFirst = resolve)))
      .mockResolvedValueOnce(jsonResponse(200, ME))
    vi.stubGlobal('fetch', fetchMock)
    function Refresh() {
      const session = useContext(SessionContext)
      return <button onClick={() => void session?.refresh()}>recharger</button>
    }
    const user = userEvent.setup()
    render(
      <SessionProvider retryDelaysMs={[0, 0]}>
        <Probe />
        <Refresh />
      </SessionProvider>,
    )

    await user.click(screen.getByRole('button', { name: 'recharger' }))
    expect(await screen.findByText('connecté : Chantal Mballa')).toBeInTheDocument()

    releaseFirst(jsonResponse(401, { error: { code: 'UNAUTHENTICATED' } }))
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.getByText('connecté : Chantal Mballa')).toBeInTheDocument()
  })
})

/**
 * First-use guidance on the business overview, driven through the real page against a fake API:
 * the tour plays once for a new owner and is recorded, the "getting started" checklist reflects the
 * account and records the steps it owns, and nothing here can block the overview when it fails.
 */
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '@/i18n'
import { SessionProvider } from '@/providers/SessionProvider'
import { ThemeProvider } from '@/providers/ThemeProvider'
import { emptyResponse, jsonResponse, mockApi, type MockRouteHandler } from '@/test/apiMock'
import { ProOverviewPage } from '@/features/pro/ProOverviewPage'

const OWNER = { id: 'u1', role: 'business_owner', fullName: 'Chantal Mballa', email: 'contact@saloneclat.cm', phoneVerifiedAt: null }
const OVERVIEW = { todayConfirmedCount: 0, pendingCount: 0, weekBookingsCount: 0, fillRatePercent: 0 }
const DAY_AGENDA = { view: 'day', date: '2026-08-10', isClosed: false, rows: [{ time: '08:00', appointments: [] }] }
const VERIFICATION = { status: 'ATTENTE', reason: null, statusDate: null, canResubmit: false, documents: [] }
const PROFILE = { name: 'Salon Éclat', logoUrl: null, bannerUrl: null }
const SUBSCRIPTION = { status: 'ESSAI', plan: 'trial' }

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderOverview({ guides = {}, guidesFail = false }: { guides?: Record<string, string>; guidesFail?: boolean } = {}) {
  const recorded: { key: string; status: unknown }[] = []
  const record = (key: string): MockRouteHandler => (info) => {
    recorded.push({ key, status: (info.body as { status?: unknown }).status })
    return emptyResponse()
  }
  vi.stubGlobal(
    'fetch',
    mockApi({
      '/api/me': () => jsonResponse(200, OWNER),
      '/api/pro/overview': () => jsonResponse(200, OVERVIEW),
      '/api/pro/agenda': () => jsonResponse(200, DAY_AGENDA),
      '/api/pro/verification': () => jsonResponse(200, VERIFICATION),
      '/api/pro/profile': () => jsonResponse(200, PROFILE),
      '/api/pro/services': () => jsonResponse(200, { services: [] }),
      '/api/pro/subscription': () => jsonResponse(200, SUBSCRIPTION),
      '/api/me/guides': () => (guidesFail ? jsonResponse(500, { error: { code: 'INTERNAL' } }) : jsonResponse(200, { guides })),
      '/api/me/guides/pro-tour': record('pro-tour'),
      '/api/me/guides/pro-checklist': record('pro-checklist'),
      '/api/me/guides/pro-hours-reviewed': record('pro-hours-reviewed'),
    }),
  )
  render(
    <ThemeProvider>
      <SessionProvider>
        <MemoryRouter initialEntries={['/pro/vue-ensemble']}>
          <Routes>
            <Route path="/pro/vue-ensemble" element={<ProOverviewPage />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </ThemeProvider>,
  )
  return { recorded }
}

describe('the business tour', () => {
  it('plays for a new owner, and is recorded as done once finished', async () => {
    const user = userEvent.setup()
    const { recorded } = renderOverview()

    expect(await screen.findByRole('dialog', { name: 'Bienvenue dans votre espace pro' })).toBeInTheDocument()
    while (!screen.queryByRole('button', { name: 'Terminer' })) {
      await user.click(screen.getByRole('button', { name: 'Suivant' }))
    }
    await user.click(screen.getByRole('button', { name: 'Terminer' }))

    await waitFor(() => expect(recorded).toContainEqual({ key: 'pro-tour', status: 'done' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('points at the checklist, the figures and the calendar along the way', async () => {
    const user = userEvent.setup()
    renderOverview()
    await screen.findByRole('dialog', { name: 'Bienvenue dans votre espace pro' })

    const titles: string[] = []
    for (;;) {
      titles.push(within(screen.getByRole('dialog')).getByRole('heading').textContent ?? '')
      const next = screen.queryByRole('button', { name: 'Suivant' })
      if (!next) break
      await user.click(next)
    }
    expect(titles).toEqual(expect.arrayContaining(['Vos premières étapes', 'Votre activité en un coup d’œil', 'Votre agenda']))
  })

  it('is recorded as dismissed when skipped', async () => {
    const user = userEvent.setup()
    const { recorded } = renderOverview()

    await screen.findByRole('dialog')
    await user.click(screen.getByRole('button', { name: 'Passer' }))

    await waitFor(() => expect(recorded).toContainEqual({ key: 'pro-tour', status: 'dismissed' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('does not play again once seen, but can be started by hand', async () => {
    const user = userEvent.setup()
    renderOverview({ guides: { 'pro-tour': 'done' } })

    await screen.findByText('Bien démarrer')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Visite guidée' }))
    expect(await screen.findByRole('dialog', { name: 'Bienvenue dans votre espace pro' })).toBeInTheDocument()
  })

  // A tour started on a page still loading would skip every step not drawn yet.
  it('keeps the tour button disabled until the page has loaded', async () => {
    let releaseOverview: (response: Response) => void = () => undefined
    const pendingOverview = new Promise<Response>((resolve) => {
      releaseOverview = resolve
    })
    vi.stubGlobal(
      'fetch',
      mockApi({
        '/api/me': () => jsonResponse(200, OWNER),
        '/api/pro/overview': () => pendingOverview as unknown as Response,
        '/api/pro/agenda': () => jsonResponse(200, DAY_AGENDA),
        '/api/pro/verification': () => jsonResponse(200, VERIFICATION),
        '/api/pro/profile': () => jsonResponse(200, PROFILE),
        '/api/pro/services': () => jsonResponse(200, { services: [] }),
        '/api/pro/subscription': () => jsonResponse(200, SUBSCRIPTION),
        '/api/me/guides': () => jsonResponse(200, { guides: { 'pro-tour': 'done' } }),
      }),
    )
    render(
      <ThemeProvider>
        <SessionProvider>
          <MemoryRouter initialEntries={['/pro/vue-ensemble']}>
            <Routes>
              <Route path="/pro/vue-ensemble" element={<ProOverviewPage />} />
            </Routes>
          </MemoryRouter>
        </SessionProvider>
      </ThemeProvider>,
    )

    expect(await screen.findByRole('button', { name: 'Visite guidée' })).toBeDisabled()
    releaseOverview(jsonResponse(200, OVERVIEW))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Visite guidée' })).toBeEnabled())
  })

  // Unknown is not "never seen": if the statuses cannot be read, nothing plays.
  it('stays quiet, and leaves the overview usable, when the guide statuses cannot be read', async () => {
    renderOverview({ guidesFail: true })

    expect(await screen.findByRole('heading', { level: 1, name: "Vue d'ensemble" })).toBeInTheDocument()
    // Give the guide request time to fail before asserting that nothing appeared.
    await waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).endsWith('/api/me/guides'))).toBe(true))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByText('Bien démarrer')).not.toBeInTheDocument()
  })
})

describe('the getting-started checklist', () => {
  it('shows the six steps of a new account, none done', async () => {
    renderOverview({ guides: { 'pro-tour': 'done' } })

    const checklist = await screen.findByRole('region', { name: 'Bien démarrer' })
    expect(within(checklist).getByText('0 étape sur 6 terminée')).toBeInTheDocument()
    expect(within(checklist).getAllByRole('listitem')).toHaveLength(6)
    expect(within(checklist).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')
  })

  it('records the opening hours as checked, and counts the step', async () => {
    const user = userEvent.setup()
    const { recorded } = renderOverview({ guides: { 'pro-tour': 'done' } })

    const checklist = await screen.findByRole('region', { name: 'Bien démarrer' })
    await user.click(within(checklist).getByRole('button', { name: 'Ils me conviennent' }))

    await waitFor(() => expect(recorded).toContainEqual({ key: 'pro-hours-reviewed', status: 'done' }))
    expect(within(checklist).getByText('1 étape sur 6 terminée')).toBeInTheDocument()
  })

  it('goes away when hidden, and says so to the server', async () => {
    const user = userEvent.setup()
    const { recorded } = renderOverview({ guides: { 'pro-tour': 'done' } })

    const checklist = await screen.findByRole('region', { name: 'Bien démarrer' })
    await user.click(within(checklist).getByRole('button', { name: 'Masquer' }))

    await waitFor(() => expect(recorded).toContainEqual({ key: 'pro-checklist', status: 'dismissed' }))
    expect(screen.queryByRole('region', { name: 'Bien démarrer' })).not.toBeInTheDocument()
  })

  it('stays hidden for an owner who hid it before', async () => {
    renderOverview({ guides: { 'pro-tour': 'done', 'pro-checklist': 'dismissed' } })

    await screen.findByRole('heading', { level: 1, name: "Vue d'ensemble" })
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Bien démarrer' })).not.toBeInTheDocument())
  })
})

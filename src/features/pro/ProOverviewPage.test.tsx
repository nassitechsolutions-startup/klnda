import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { SessionProvider } from '../../providers/SessionProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { ProOverviewPage } from './ProOverviewPage'

type RequestInfo_ = { search: string; method: string; body: unknown }
type RouteHandler = (info: RequestInfo_) => Response

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function mockApi(handlers: Record<string, RouteHandler>) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input.toString())
    const handler = handlers[url.pathname]
    if (!handler) throw new Error(`Unhandled request in test: ${url.pathname}`)
    const body: unknown = init?.body ? JSON.parse(init.body as string) : undefined
    return handler({ search: url.search, method: init?.method ?? 'GET', body })
  })
}

const OWNER = { id: 'u1', role: 'business_owner', fullName: 'Chantal Mballa', email: 'contact@saloneclat.cm', phoneVerifiedAt: null }

const OVERVIEW = { todayConfirmedCount: 2, pendingCount: 3, weekBookingsCount: 15, fillRatePercent: 42 }

const PAST_APPT = {
  id: 'appt-1',
  publicRef: 'KLN-1001',
  status: 'CONFIRME',
  startsAt: '2020-01-06T08:00:00.000Z',
  endsAt: '2020-01-06T08:30:00.000Z',
  requestedAt: '2020-01-05T08:00:00.000Z',
  decidedAt: '2020-01-05T09:00:00.000Z',
  declineReason: null,
  proposedStartsAt: null,
  service: { name: 'Coupe', durationMinutes: 30, priceXaf: 5000, bufferMinutes: 10 },
  client: { name: 'Aline Test', phone: '+237699000000' },
}

const DAY_AGENDA = {
  view: 'day',
  date: '2026-08-10',
  isClosed: false,
  rows: [
    { time: '08:00', appointments: [] },
    { time: '09:00', appointments: [PAST_APPT] },
  ],
}

const WEEK_AGENDA = {
  view: 'week',
  weekStart: '2026-08-10',
  days: Array.from({ length: 7 }, (_, i) => ({ date: `2026-08-${10 + i}`, weekday: i, isClosed: i === 6 })),
  rows: [{ time: '09:00', cells: Array.from({ length: 7 }, (_, i) => ({ date: `2026-08-${10 + i}`, appointments: i === 0 ? [PAST_APPT] : [] })) }],
}

beforeEach(() => {
  vi.stubGlobal('fetch', mockApi({}))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderPage(handlers: Record<string, RouteHandler>) {
  vi.stubGlobal(
    'fetch',
    mockApi({
      '/api/me': () => jsonResponse(200, OWNER),
      '/api/pro/overview': () => jsonResponse(200, OVERVIEW),
      '/api/pro/agenda': (info) => jsonResponse(200, info.search.includes('view=week') ? WEEK_AGENDA : DAY_AGENDA),
      ...handlers,
    }),
  )
  return render(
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
}

describe('ProOverviewPage', () => {
  it('shows the KPI values and the pending banner', async () => {
    renderPage({})

    expect(await screen.findByText('42%')).toBeInTheDocument()
    expect(screen.getByText('15')).toBeInTheDocument()
    expect(screen.getByText('3 demandes attendent votre réponse.')).toBeInTheDocument()
  })

  it('shows a past confirmed appointment in its day-view row with a no-show action', async () => {
    renderPage({})

    expect(await screen.findByText('Aline Test')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Absence client' })).toBeInTheDocument()
  })

  it('marks a no-show and reloads the agenda', async () => {
    const user = userEvent.setup()
    const noShowSpy = vi.fn(() => jsonResponse(200, { id: 'appt-1', status: 'NO_SHOW' }))
    renderPage({ '/api/pro/appointments/appt-1/no-show': () => noShowSpy() })

    await screen.findByText('Aline Test')
    await user.click(screen.getByRole('button', { name: 'Absence client' }))

    await waitFor(() => expect(noShowSpy).toHaveBeenCalled())
    expect(await screen.findByText('Absence enregistrée.')).toBeInTheDocument()
  })

  it('switches to the week view and shows the appointment chip', async () => {
    const user = userEvent.setup()
    renderPage({})

    await screen.findByText('Aline Test')
    await user.click(screen.getByRole('button', { name: 'Semaine' }))

    expect(await screen.findAllByText('Aline Test')).not.toHaveLength(0)
  })
})

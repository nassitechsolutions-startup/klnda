import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { SessionProvider } from '../../providers/SessionProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { AdminOverviewPage } from './AdminOverviewPage'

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

const ADMIN = { id: 'a1', role: 'admin', fullName: 'Arnaud Ngassa', email: 'arnaud@klnda.cm', phoneVerifiedAt: null }

const OVERVIEW_DAY = {
  period: 'day',
  kpis: { activeBusinesses: 214, pendingKyc: 3, appointmentsInPeriod: 42, mobileMoneyCollectedXaf: 84000, impayeCount: 2 },
  chart: {
    buckets: Array.from({ length: 7 }, (_, i) => ({ label: `2026-08-0${i + 1}`, appointments: i, signups: i })),
  },
  actionsRequired: {
    kycPending: { count: 3, oldestDays: 5 },
    impaye: { count: 2, oldestDays: 3 },
  },
}

const OVERVIEW_WEEK = { ...OVERVIEW_DAY, period: 'week', chart: { buckets: Array.from({ length: 8 }, (_, i) => ({ label: `2026-08-0${i + 1}`, appointments: i, signups: i })) } }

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
      '/api/me': () => jsonResponse(200, ADMIN),
      ...handlers,
    }),
  )
  return render(
    <ThemeProvider>
      <SessionProvider>
        <MemoryRouter initialEntries={['/admin/vue-ensemble']}>
          <Routes>
            <Route path="/admin/vue-ensemble" element={<AdminOverviewPage />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </ThemeProvider>,
  )
}

describe('AdminOverviewPage', () => {
  it('shows the KPI values and the needs-action cards', async () => {
    renderPage({ '/api/admin/overview': () => jsonResponse(200, OVERVIEW_DAY) })

    expect(await screen.findByText('214')).toBeInTheDocument()
    expect(screen.getByText('84 000 FCFA')).toBeInTheDocument()
    expect(screen.getByText('Le plus ancien attend depuis 5 jours.')).toBeInTheDocument()
    expect(screen.getByText('Le plus ancien est en retard depuis 3 jours.')).toBeInTheDocument()
    expect(screen.getByText('2 impayés en cours')).toBeInTheDocument()
  })

  it('counts a single unpaid subscription in the singular', async () => {
    renderPage({ '/api/admin/overview': () => jsonResponse(200, { ...OVERVIEW_DAY, kpis: { ...OVERVIEW_DAY.kpis, impayeCount: 1 } }) })

    expect(await screen.findByText('1 impayé en cours')).toBeInTheDocument()
  })

  it('switches the period and refetches the chart', async () => {
    const user = userEvent.setup()
    const overviewSpy = vi.fn((info: RequestInfo_) => jsonResponse(200, info.search.includes('period=week') ? OVERVIEW_WEEK : OVERVIEW_DAY))
    renderPage({ '/api/admin/overview': overviewSpy })

    await screen.findByText('214')
    await user.click(screen.getByRole('button', { name: 'Semaine' }))

    expect(overviewSpy).toHaveBeenCalled()
    expect(await screen.findByText('214')).toBeInTheDocument()
  })

  it('shows an unauthorized message for a non-admin session', async () => {
    renderPage({
      '/api/me': () => jsonResponse(200, { id: 'c1', role: 'client', fullName: 'Client Test', email: 'c@test.cm', phoneVerifiedAt: null }),
    })

    expect(await screen.findByText('Cette page est réservée aux comptes administrateurs.')).toBeInTheDocument()
  })
})

describe('AdminOverviewPage guided tour', () => {
  it('plays once for a new admin and records it when skipped', async () => {
    const user = userEvent.setup()
    const recorded: unknown[] = []
    renderPage({
      '/api/admin/overview': () => jsonResponse(200, OVERVIEW_DAY),
      '/api/me/guides': () => jsonResponse(200, { guides: {} }),
      '/api/me/guides/admin-tour': (info) => {
        recorded.push(info.body)
        return new Response(null, { status: 204 })
      },
    })

    expect(await screen.findByRole('dialog', { name: 'Bienvenue dans le back-office' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Passer' }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(recorded).toEqual([{ status: 'dismissed' }])
  })

  it('does not play for an admin who has seen it', async () => {
    renderPage({
      '/api/admin/overview': () => jsonResponse(200, OVERVIEW_DAY),
      '/api/me/guides': () => jsonResponse(200, { guides: { 'admin-tour': 'done' } }),
    })

    await screen.findByText('214')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Visite guidée' })).toBeInTheDocument()
  })
})

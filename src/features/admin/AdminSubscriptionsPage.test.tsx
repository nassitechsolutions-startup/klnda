import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { SessionProvider } from '../../providers/SessionProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { AdminSubscriptionsPage } from './AdminSubscriptionsPage'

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

const SUB_IMPAYE = {
  id: 's1',
  businessId: 'b1',
  businessName: 'Spa Nkolbisson',
  city: 'Yaoundé',
  plan: 'monthly',
  status: 'IMPAYE',
  amountXaf: 25000,
  nextDueOn: '2026-07-29',
  lateDays: 13,
}

const COUNTS = { all: 1, ESSAI: 0, ACTIF: 0, IMPAYE: 1, COUPE: 0 }
const KPIS = { recurringMonthlyXaf: 0, activeCount: 0, impayeCount: 1, trialCount: 0, trialEndingThisWeekCount: 0 }

function detailFor(status: string) {
  return { ...SUB_IMPAYE, status, payments: [{ date: '2026-08-11T00:00:00Z', ref: 'MM-8899210', amountXaf: 25000, periodLabel: 'août 2026', status: 'ECHEC' }] }
}

beforeEach(() => {
  vi.stubGlobal('fetch', mockApi({}))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function renderPage(initialPath: string, handlers: Record<string, RouteHandler>) {
  vi.stubGlobal(
    'fetch',
    mockApi({
      '/api/me': () => jsonResponse(200, ADMIN),
      '/api/admin/subscriptions': () => jsonResponse(200, { subscriptions: [SUB_IMPAYE], counts: COUNTS, kpis: KPIS }),
      ...handlers,
    }),
  )
  return render(
    <ThemeProvider>
      <SessionProvider>
        <MemoryRouter initialEntries={[initialPath]}>
          <Routes>
            <Route path="/admin/abonnements" element={<AdminSubscriptionsPage />} />
            <Route path="/admin/abonnements/:id" element={<AdminSubscriptionsPage />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </ThemeProvider>,
  )
}

describe('AdminSubscriptionsPage', () => {
  it('shows an unauthorized message for a non-admin session', async () => {
    renderPage('/admin/abonnements', {
      '/api/me': () => jsonResponse(200, { id: 'c1', role: 'client', fullName: 'Client Test', email: 'c@test.cm', phoneVerifiedAt: null }),
    })
    expect(await screen.findByText('Cette page est réservée aux comptes administrateurs.')).toBeInTheDocument()
  })

  it('lists an impayé subscription with its relance/cut-access shortcuts (spec §10.5)', async () => {
    renderPage('/admin/abonnements', {})

    expect(await screen.findByText('Spa Nkolbisson')).toBeInTheDocument()
    expect(screen.getByText('Impayé · 1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Relancer/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: "Couper l'accès" })).toBeInTheDocument()
  })

  it('relaunches an impayé subscription and shows a confirmation toast', async () => {
    const user = userEvent.setup()
    const relaunchSpy = vi.fn(() => jsonResponse(200, { id: 's1' }))
    renderPage('/admin/abonnements', { '/api/admin/subscriptions/s1/relance': relaunchSpy })

    await user.click(await screen.findByRole('button', { name: /Relancer/ }))

    expect(relaunchSpy).toHaveBeenCalled()
    expect(await screen.findByText('Relance envoyée.')).toBeInTheDocument()
  })

  it('cuts access via the confirm modal without requiring a reason (spec §10.5/§5.7)', async () => {
    const user = userEvent.setup()
    const cutSpy = vi.fn(() => jsonResponse(200, { id: 's1', status: 'COUPE' }))
    renderPage('/admin/abonnements', { '/api/admin/subscriptions/s1/cut-access': cutSpy })

    await user.click(await screen.findByRole('button', { name: "Couper l'accès" }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: "Couper l'accès" }))

    expect(cutSpy).toHaveBeenCalledWith(expect.objectContaining({ body: { reason: '' } }))
    expect(await screen.findByText('Accès coupé.')).toBeInTheDocument()
  })

  it('shows the subscription detail with its payment history', async () => {
    renderPage('/admin/abonnements/s1', { '/api/admin/subscriptions/s1': () => jsonResponse(200, detailFor('IMPAYE')) })

    expect(await screen.findByText('Spa Nkolbisson')).toBeInTheDocument()
    expect(screen.getByText('13 jours de retard')).toBeInTheDocument()
    expect(screen.getByText('MM-8899210')).toBeInTheDocument()
    expect(screen.getByText('Échec')).toBeInTheDocument()
  })
})

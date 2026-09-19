import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { SessionProvider } from '../../providers/SessionProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { ProSubscriptionPage } from './ProSubscriptionPage'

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

const PRICES = { monthlyXaf: 12000, yearlyXaf: 120000, yearlyDiscountPct: 17 }

const SUB_ESSAI = {
  status: 'ESSAI',
  plan: 'trial',
  amountXaf: 0,
  trialStartedAt: '2026-06-01T00:00:00.000Z',
  trialEndsAt: '2026-06-15T00:00:00.000Z',
  trialDaysLeft: 9,
  trialLengthDays: 14,
  currentPeriodStart: null,
  currentPeriodEnd: null,
  nextDueOn: null,
  autoRenew: true,
  pastDueSince: null,
  cutOffAt: null,
  cancelRequestedAt: null,
  accessEndsAt: null,
  previousPlan: null,
  prices: PRICES,
}

const SUB_ACTIF = {
  ...SUB_ESSAI,
  status: 'ACTIF',
  plan: 'monthly',
  amountXaf: 12000,
  currentPeriodStart: '2026-06-14T00:00:00.000Z',
  currentPeriodEnd: '2026-07-14T00:00:00.000Z',
  nextDueOn: '2026-07-14',
  trialDaysLeft: null,
}

const SUB_RESILIE = {
  ...SUB_ACTIF,
  status: 'RESILIE',
  autoRenew: false,
  cancelRequestedAt: '2026-06-20T00:00:00.000Z',
  accessEndsAt: '2026-07-14T00:00:00.000Z',
  previousPlan: 'monthly',
}

const PAYMENT_PAID = {
  id: 'pay-1',
  providerRef: 'MM-1234567',
  msisdn: null,
  amountXaf: 12000,
  periodLabel: 'juil. 2026',
  status: 'PAYE',
  attemptedAt: '2026-06-14T00:00:00.000Z',
  paidAt: '2026-06-14T00:05:00.000Z',
  failureCode: null,
  failureMessage: null,
  hasReceipt: true,
}

const PAYMENT_FAILED = { ...PAYMENT_PAID, id: 'pay-2', status: 'ECHEC', paidAt: null, hasReceipt: false }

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
      '/api/pro/payments': () => jsonResponse(200, { payments: [] }),
      ...handlers,
    }),
  )
  return render(
    <ThemeProvider>
      <SessionProvider>
        <MemoryRouter initialEntries={['/pro/abonnement']}>
          <Routes>
            <Route path="/pro/abonnement" element={<ProSubscriptionPage />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </ThemeProvider>,
  )
}

describe('ProSubscriptionPage', () => {
  it('shows the trial headline and days-left meter', async () => {
    renderPage({ '/api/pro/subscription': () => jsonResponse(200, SUB_ESSAI) })

    expect(await screen.findByText('Essai gratuit en cours')).toBeInTheDocument()
    expect(screen.getByText('9 restants')).toBeInTheDocument()
  })

  it('shows the active headline, details, and payment history', async () => {
    renderPage({
      '/api/pro/subscription': () => jsonResponse(200, SUB_ACTIF),
      '/api/pro/payments': () => jsonResponse(200, { payments: [PAYMENT_PAID] }),
    })

    expect(await screen.findByText('Abonnement mensuel actif')).toBeInTheDocument()
    expect(screen.getAllByText('12 000 FCFA').length).toBeGreaterThan(0)
    expect(screen.getByText('Payé')).toBeInTheDocument()
  })

  it('activates the selected plan and shows a confirmation toast', async () => {
    const user = userEvent.setup()
    const activateSpy = vi.fn(() => jsonResponse(200, SUB_ACTIF))
    renderPage({
      '/api/pro/subscription': () => jsonResponse(200, SUB_ESSAI),
      '/api/pro/subscription/activate': (info) => (info.body ? activateSpy() : jsonResponse(200, SUB_ESSAI)),
    })

    await screen.findByText('Essai gratuit en cours')
    await user.click(screen.getByRole('button', { name: 'Payer par Mobile Money' }))

    await waitFor(() => expect(activateSpy).toHaveBeenCalled())
    expect(await screen.findByText('Abonnement activé.')).toBeInTheDocument()
  })

  it('cancels through the two-step confirmation modal (spec §10.6)', async () => {
    const user = userEvent.setup()
    const cancelSpy = vi.fn(() => jsonResponse(200, SUB_RESILIE))
    renderPage({
      '/api/pro/subscription': () => jsonResponse(200, SUB_ACTIF),
      '/api/pro/subscription/cancel': () => cancelSpy(),
    })

    await screen.findByText('Abonnement mensuel actif')
    await user.click(screen.getByRole('button', { name: 'Résilier mon abonnement' }))
    expect(await screen.findByText('Résilier votre abonnement ?')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Continuer' }))

    await user.type(screen.getByLabelText('Confirmation'), 'nope')
    await user.click(screen.getByRole('button', { name: 'Résilier définitivement' }))
    expect(await screen.findByText('Saisissez exactement RESILIER pour confirmer.')).toBeInTheDocument()
    expect(cancelSpy).not.toHaveBeenCalled()

    await user.clear(screen.getByLabelText('Confirmation'))
    await user.type(screen.getByLabelText('Confirmation'), 'RESILIER')
    await user.click(screen.getByRole('button', { name: 'Résilier définitivement' }))

    await waitFor(() => expect(cancelSpy).toHaveBeenCalled())
    expect(await screen.findByText('Abonnement résilié.')).toBeInTheDocument()
  })

  it('reactivates a cancelled subscription', async () => {
    const user = userEvent.setup()
    const reactivateSpy = vi.fn(() => jsonResponse(200, SUB_ACTIF))
    renderPage({
      '/api/pro/subscription': () => jsonResponse(200, SUB_RESILIE),
      '/api/pro/subscription/reactivate': () => reactivateSpy(),
    })

    await user.click(await screen.findByRole('button', { name: "Réactiver l'abonnement" }))

    await waitFor(() => expect(reactivateSpy).toHaveBeenCalled())
    expect(await screen.findByText('Abonnement réactivé.')).toBeInTheDocument()
  })

  it('shows the receipt-unavailable toast for a failed payment without calling the API', async () => {
    const user = userEvent.setup()
    renderPage({
      '/api/pro/subscription': () => jsonResponse(200, SUB_ACTIF),
      '/api/pro/payments': () => jsonResponse(200, { payments: [PAYMENT_FAILED] }),
    })

    await screen.findByText('Échoué')
    await user.click(screen.getByRole('button', { name: 'Reçu' }))

    expect(await screen.findByText('Aucun reçu disponible.')).toBeInTheDocument()
  })
})

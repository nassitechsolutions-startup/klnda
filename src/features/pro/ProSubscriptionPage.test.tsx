import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import '../../i18n'
import { PublicSettingsProvider } from '../../providers/PublicSettingsProvider'
import { SessionProvider } from '../../providers/SessionProvider'
import { ThemeProvider } from '../../providers/ThemeProvider'
import { DEFAULT_PUBLIC_SETTINGS } from '../../test/apiMock'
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
      '/api/settings/public': () => jsonResponse(200, DEFAULT_PUBLIC_SETTINGS),
      ...handlers,
    }),
  )
  return render(
    <ThemeProvider>
      <SessionProvider>
        <PublicSettingsProvider>
          <MemoryRouter initialEntries={['/pro/abonnement']}>
            <Routes>
              <Route path="/pro/abonnement" element={<ProSubscriptionPage />} />
            </Routes>
          </MemoryRouter>
        </PublicSettingsProvider>
      </SessionProvider>
    </ThemeProvider>,
  )
}

describe('ProSubscriptionPage', () => {
  // §10.2: before the file is validated no trial runs and nothing can be paid; the screen says when
  // the trial will start rather than offering plans that the API would refuse.
  it('tells a business under review that its trial starts at validation, with nothing to pay', async () => {
    renderPage({
      '/api/pro/subscription': () =>
        jsonResponse(200, {
          awaitingValidation: true,
          kycStatus: 'ATTENTE',
          plan: 'trial',
          hasAccess: false,
          trialLengthDays: 14,
          prices: { monthlyXaf: 12000, yearlyXaf: 120000, yearlyDiscountPct: 17 },
          paymentsMode: 'live',
        }),
    })

    expect(await screen.findByText('Votre essai gratuit de 14 jours démarrera à la validation de votre dossier.')).toBeInTheDocument()
    expect(screen.getByText('Dossier en vérification')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Payer par Mobile Money/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Essai gratuit en cours')).not.toBeInTheDocument()
  })

  // A rejected file is not under review: it waits for the owner to correct and resubmit it.
  it('tells a rejected business to correct its file, not that it is under review', async () => {
    renderPage({
      '/api/pro/subscription': () =>
        jsonResponse(200, {
          awaitingValidation: true,
          kycStatus: 'REJETE',
          plan: 'trial',
          hasAccess: false,
          trialLengthDays: 14,
          prices: { monthlyXaf: 12000, yearlyXaf: 120000, yearlyDiscountPct: 17 },
          paymentsMode: 'live',
        }),
    })

    expect(await screen.findByText('Dossier à corriger')).toBeInTheDocument()
    expect(screen.getByText(/corrigez-le depuis Profil/)).toBeInTheDocument()
    expect(screen.queryByText('Dossier en vérification')).not.toBeInTheDocument()
  })

  // PAYMENTS_MODE=test: nobody should take a sandbox subscription for a paid one.
  it('says payments are test payments while SasPay runs in test mode', async () => {
    renderPage({ '/api/pro/subscription': () => jsonResponse(200, { ...SUB_ESSAI, paymentsMode: 'test' }) })

    expect(await screen.findByText('Mode test.')).toBeInTheDocument()
    expect(screen.getByText(/aucun argent réel/)).toBeInTheDocument()
  })

  // The mode arrives with the subscription itself, so once the page shows it the banner is decided.
  it('says nothing of the kind with real payments', async () => {
    renderPage({ '/api/pro/subscription': () => jsonResponse(200, { ...SUB_ESSAI, paymentsMode: 'live' }) })

    expect(await screen.findByText('Essai gratuit en cours')).toBeInTheDocument()
    expect(screen.queryByText('Mode test.')).not.toBeInTheDocument()
  })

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

  // §10.5: starting a collection is not paying for it. The server pushes a Mobile Money request to
  // the subscriber's handset and answers 202; the subscription becomes ACTIF only once SasPay's
  // signed webhook settles the payment. The screen must say that rather than claim success.
  it('asks the professional to approve the request on their phone', async () => {
    const user = userEvent.setup()
    const activateSpy = vi.fn(() =>
      jsonResponse(202, {
        subscription: SUB_ESSAI,
        pendingPayment: { id: 'pay-1', amountXaf: 12000, msisdn: '+237655001122', status: 'PENDING' },
      }),
    )
    renderPage({
      '/api/pro/subscription': () => jsonResponse(200, SUB_ESSAI),
      '/api/pro/subscription/activate': (info) => (info.body ? activateSpy() : jsonResponse(200, SUB_ESSAI)),
    })

    await screen.findByText('Essai gratuit en cours')
    await user.click(screen.getByRole('button', { name: 'Payer par Mobile Money' }))

    await waitFor(() => expect(activateSpy).toHaveBeenCalled())
    expect(await screen.findByText('Validez le paiement sur votre téléphone')).toBeInTheDocument()
    // Naming the number is the point: it tells the professional which handset to look at.
    expect(screen.getByText(/\+237655001122/)).toBeInTheDocument()
    // No success claimed while nothing has been paid.
    expect(screen.queryByText('Abonnement activé.')).not.toBeInTheDocument()
  })

  // Orange Money through SasPay: no push, the approval happens on SasPay's page.
  it('offers the Orange Money payment page when the operator sends no push', async () => {
    const user = userEvent.setup()
    renderPage({
      '/api/pro/subscription': () => jsonResponse(200, SUB_ESSAI),
      '/api/pro/subscription/activate': (info) =>
        info.body
          ? jsonResponse(202, {
              subscription: SUB_ESSAI,
              pendingPayment: { id: 'pay-1', amountXaf: 12000, msisdn: '+237690001122', status: 'PENDING', checkoutUrl: 'https://pay.saspay.me/c/abc' },
            })
          : jsonResponse(200, SUB_ESSAI),
    })

    await screen.findByText('Essai gratuit en cours')
    await user.click(screen.getByRole('button', { name: 'Payer par Mobile Money' }))

    const link = await screen.findByRole('link', { name: 'Ouvrir la page de paiement' })
    expect(link).toHaveAttribute('href', 'https://pay.saspay.me/c/abc')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(screen.queryByText('Validez le paiement sur votre téléphone')).not.toBeInTheDocument()
  })

  // A reload must not lose a payment that waits for approval: the server refuses a second one.
  it('shows a pending payment again after a reload, with its Orange Money page', async () => {
    renderPage({
      '/api/pro/subscription': () => jsonResponse(200, SUB_ESSAI),
      '/api/pro/payments': () =>
        jsonResponse(200, {
          payments: [
            {
              ...PAYMENT_PAID,
              id: 'pay-9',
              status: 'PENDING',
              paidAt: null,
              hasReceipt: false,
              msisdn: '+237690001122',
              checkoutUrl: 'https://pay.saspay.me/c/xyz',
            },
          ],
        }),
    })

    const link = await screen.findByRole('link', { name: 'Ouvrir la page de paiement' })
    expect(link).toHaveAttribute('href', 'https://pay.saspay.me/c/xyz')
    // No second attempt offered while this one waits.
    expect(screen.getByRole('button', { name: /En attente de validation/ })).toBeDisabled()
  })

  // Defence in depth: a link that is not https is never offered, whatever the server sent.
  it('never offers a payment link that is not https', async () => {
    const user = userEvent.setup()
    renderPage({
      '/api/pro/subscription': () => jsonResponse(200, SUB_ESSAI),
      '/api/pro/subscription/activate': (info) =>
        info.body
          ? jsonResponse(202, {
              subscription: SUB_ESSAI,
              pendingPayment: { id: 'pay-1', amountXaf: 12000, msisdn: '+237690001122', status: 'PENDING', checkoutUrl: 'javascript:alert(1)' },
            })
          : jsonResponse(200, SUB_ESSAI),
    })

    await screen.findByText('Essai gratuit en cours')
    await user.click(screen.getByRole('button', { name: 'Payer par Mobile Money' }))

    expect(await screen.findByText('Validez le paiement sur votre téléphone')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Ouvrir la page de paiement' })).not.toBeInTheDocument()
  })

  // A second push would ask the subscriber to approve two debits for the same period.
  it('does not offer a second payment while one is awaiting approval', async () => {
    const user = userEvent.setup()
    renderPage({
      '/api/pro/subscription': () => jsonResponse(200, SUB_ESSAI),
      '/api/pro/subscription/activate': () =>
        jsonResponse(202, {
          subscription: SUB_ESSAI,
          pendingPayment: { id: 'pay-1', amountXaf: 12000, msisdn: '+237655001122', status: 'PENDING' },
        }),
    })

    await screen.findByText('Essai gratuit en cours')
    await user.click(screen.getByRole('button', { name: 'Payer par Mobile Money' }))

    expect(await screen.findByRole('button', { name: /En attente de validation/ })).toBeDisabled()
  })

  // The payment settles, the subscription activates, and only then is there something to confirm.
  it('confirms once the payment has settled', async () => {
    const user = userEvent.setup()
    let settled = false
    renderPage({
      '/api/pro/subscription': () => jsonResponse(200, settled ? SUB_ACTIF : SUB_ESSAI),
      '/api/pro/subscription/activate': () => {
        settled = true
        return jsonResponse(202, {
          subscription: SUB_ESSAI,
          pendingPayment: { id: 'pay-1', amountXaf: 12000, msisdn: '+237655001122', status: 'PENDING' },
        })
      },
      '/api/pro/payments': () => jsonResponse(200, { payments: settled ? [{ ...PAYMENT_PAID, id: 'pay-1' }] : [] }),
    })

    await screen.findByText('Essai gratuit en cours')
    await user.click(screen.getByRole('button', { name: 'Payer par Mobile Money' }))

    // Polls every five seconds, so this genuinely waits for one tick.
    expect(await screen.findByText('Abonnement activé.', undefined, { timeout: 15_000 })).toBeInTheDocument()
  })

  // "Ce règlement a échoué : aucun montant n'a été prélevé." (§10.5) — the professional has to know
  // they can try again, which is the opposite of a silent failure.
  it('says so when the payment does not go through', async () => {
    const user = userEvent.setup()
    let settled = false
    renderPage({
      '/api/pro/subscription': () => jsonResponse(200, SUB_ESSAI),
      '/api/pro/subscription/activate': () => {
        settled = true
        return jsonResponse(202, {
          subscription: SUB_ESSAI,
          pendingPayment: { id: 'pay-1', amountXaf: 12000, msisdn: '+237655001122', status: 'PENDING' },
        })
      },
      '/api/pro/payments': () =>
        jsonResponse(200, {
          payments: settled
            ? [{ ...PAYMENT_PAID, id: 'pay-1', status: 'ECHEC', paidAt: null, hasReceipt: false, failureCode: 'INSUFFICIENT_FUNDS' }]
            : [],
        }),
    })

    await screen.findByText('Essai gratuit en cours')
    await user.click(screen.getByRole('button', { name: 'Payer par Mobile Money' }))

    expect(await screen.findByRole('alert', undefined, { timeout: 15_000 })).toHaveTextContent("Le paiement n'a pas abouti")
  })

  // A deployment without SasPay credentials refuses rather than granting the subscription. The screen
  // has to explain that instead of showing a generic error.
  // The account number is only a default: a subscriber often pays from another phone or operator.
  it('starts from the account number and debits the one the payer types instead', async () => {
    const user = userEvent.setup()
    const bodies: unknown[] = []
    renderPage({
      '/api/pro/subscription': () => jsonResponse(200, { ...SUB_ESSAI, defaultMsisdn: '+237677123456' }),
      '/api/pro/subscription/activate': (info) => {
        bodies.push(info.body)
        return jsonResponse(202, { subscription: SUB_ESSAI, pendingPayment: { id: 'pay-1', amountXaf: 12000, msisdn: '+237699001122', status: 'PENDING' } })
      },
    })

    const field = await screen.findByLabelText('Numéro Mobile Money à débiter')
    expect(field).toHaveValue('677 12 34 56')
    await user.clear(field)
    await user.type(field, '699 00 11 22')
    await user.click(screen.getByRole('button', { name: 'Payer par Mobile Money' }))

    await waitFor(() => expect(bodies).toHaveLength(1))
    expect(bodies[0]).toEqual({ plan: 'monthly', msisdn: '699 00 11 22' })
    expect(await screen.findByText(/\+237699001122/)).toBeInTheDocument()
  })

  it('says so when the typed number is not an MTN or Orange number', async () => {
    const user = userEvent.setup()
    renderPage({
      '/api/pro/subscription': () => jsonResponse(200, { ...SUB_ESSAI, defaultMsisdn: '+237677123456' }),
      '/api/pro/subscription/activate': () => jsonResponse(400, { error: { code: 'PHONE_INVALID', field: 'msisdn' } }),
    })

    const field = await screen.findByLabelText('Numéro Mobile Money à débiter')
    await user.clear(field)
    await user.type(field, '612')
    await user.click(screen.getByRole('button', { name: 'Payer par Mobile Money' }))

    expect(await screen.findByRole('alert')).toHaveTextContent("n'est pas un numéro MTN MoMo ou Orange Money valide")
  })

  it('explains that Mobile Money is unavailable', async () => {
    const user = userEvent.setup()
    renderPage({
      '/api/pro/subscription': () => jsonResponse(200, SUB_ESSAI),
      '/api/pro/subscription/activate': () => jsonResponse(503, { error: { code: 'PAYMENTS_NOT_CONFIGURED' } }),
    })

    await screen.findByText('Essai gratuit en cours')
    await user.click(screen.getByRole('button', { name: 'Payer par Mobile Money' }))

    expect(await screen.findByRole('alert')).toHaveTextContent("Le paiement Mobile Money n'est pas disponible")
  })

  it('explains that the operator could not be reached', async () => {
    const user = userEvent.setup()
    renderPage({
      '/api/pro/subscription': () => jsonResponse(200, SUB_ESSAI),
      '/api/pro/subscription/activate': () => jsonResponse(502, { error: { code: 'PAYMENT_INIT_FAILED' } }),
    })

    await screen.findByText('Essai gratuit en cours')
    await user.click(screen.getByRole('button', { name: 'Payer par Mobile Money' }))

    expect(await screen.findByRole('alert')).toHaveTextContent("Impossible de joindre l'opérateur Mobile Money")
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

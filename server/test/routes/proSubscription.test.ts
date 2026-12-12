import { describe, expect, it } from 'vitest'
import { createAdminSession, createOwnerSession, createTestBusiness } from '../helpers/fixtures.js'
import { testDb } from '../helpers/testDb.js'
import { createHmac } from 'node:crypto'
import { buildTestApp, buildTestAppWithoutPayments, TEST_SASPAY_WEBHOOK_SECRET } from '../helpers/testApp.js'

describe('GET /api/pro/subscription', () => {
  it('lazily starts a trial when the business has no subscription row yet (spec §10.2)', async () => {
    const { app } = buildTestApp()
    const { businessId, ownerEmail } = await createTestBusiness()
    await testDb().query('DELETE FROM subscriptions WHERE business_id = $1', [businessId])
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'GET', url: '/api/pro/subscription', headers: { cookie } })
    expect(response.statusCode).toBe(200)
    const body = response.json()
    expect(body.status).toBe('ESSAI')
    expect(body.plan).toBe('trial')
    expect(body.trialDaysLeft).toBeGreaterThan(0)
    expect(body.prices.monthlyXaf).toBeGreaterThan(0)
  })

  it('returns the existing subscription row without creating a second one', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness({ subscriptionStatus: 'IMPAYE' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'GET', url: '/api/pro/subscription', headers: { cookie } })
    expect(response.json().status).toBe('IMPAYE')
  })

  // A status of ACTIF can outlive the period it was paid for until a job notices. Screens that ask
  // "is it active" read hasAccess, which follows the dates like write access and search do.
  it('reports access from the dates, not from a status that has not caught up', async () => {
    const { app } = buildTestApp()
    const { businessId, ownerEmail } = await createTestBusiness({ subscriptionStatus: 'ACTIF' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const active = await app.inject({ method: 'GET', url: '/api/pro/subscription', headers: { cookie } })
    expect(active.json()).toMatchObject({ status: 'ACTIF', hasAccess: true })

    // §9.7: a lapsed period keeps access during the seven-day grace before the cut...
    await testDb().query(`UPDATE subscriptions SET current_period_end = now() - interval '1 day' WHERE business_id = $1`, [businessId])
    const inGrace = await app.inject({ method: 'GET', url: '/api/pro/subscription', headers: { cookie } })
    expect(inGrace.json()).toMatchObject({ status: 'ACTIF', hasAccess: true })

    // ...and loses it once the grace has run out, even though the status still says ACTIF.
    await testDb().query(`UPDATE subscriptions SET current_period_end = now() - interval '8 days' WHERE business_id = $1`, [businessId])
    const lapsed = await app.inject({ method: 'GET', url: '/api/pro/subscription', headers: { cookie } })
    expect(lapsed.json()).toMatchObject({ status: 'ACTIF', hasAccess: false })
  })
})

describe('POST /api/pro/subscription/activate', () => {
  // §10.5: the collection is asynchronous — the subscriber approves the debit on their handset.
  // This endpoint starts it and records a PENDING payment; it must NOT activate the subscription.
  // It used to synthesize a PAYE row and activate immediately, which in production would have
  // handed out free subscriptions.
  it('starts a real collection and leaves the subscription unchanged until it settles', async () => {
    const { app, paymentGateway } = buildTestApp()
    const { businessId, ownerEmail } = await createTestBusiness({ subscriptionStatus: 'ESSAI' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', headers: { cookie }, payload: { plan: 'monthly' } })

    // 202: accepted and awaiting the subscriber's approval, not done.
    expect(response.statusCode).toBe(202)
    const body = response.json()
    expect(body.pendingPayment).toMatchObject({ status: 'PENDING' })
    // Still on trial. Nothing has been paid.
    expect(body.subscription.status).toBe('ESSAI')

    const payments = await app.inject({ method: 'GET', url: '/api/pro/payments', headers: { cookie } })
    expect(payments.json().payments).toEqual([
      // §17.15: a payment that has not succeeded has no receipt.
      expect.objectContaining({ status: 'PENDING', hasReceipt: false }),
    ])

    // The plan and the amount are recorded now, so the webhook knows which period the payment buys.
    const row = (
      await testDb().query<{ amount_xaf: number; plan: string; status: string }>(
        'SELECT amount_xaf, plan, status FROM subscriptions WHERE business_id = $1',
        [businessId],
      )
    ).rows[0]
    expect(row?.plan).toBe('monthly')
    expect(row?.amount_xaf).toBeGreaterThan(0)
    expect(row?.status).toBe('ESSAI')

    // Our own payments.id travels as SasPay's idempotency key and metadata: what makes a retried
    // init idempotent on SasPay's side, and what finds the row again if SasPay's id was never stored.
    expect(paymentGateway.lastCollection().externalId).toBe(body.pendingPayment.id)
    expect(paymentGateway.lastCollection().amountXaf).toBe(row?.amount_xaf)
    expect(paymentGateway.lastCollection().operator).toBe('MTN')
  })

  // SasPay: the row records which provider holds it (the SasPay webhook only settles its own), the
  // payer travels with the collection, and Orange Money's approval page reaches the browser.
  it('through SasPay, records the provider, sends the payer and returns the checkout page', async () => {
    const { app, paymentGateway } = buildTestApp()
    paymentGateway.nextProviderRef = crypto.randomUUID()
    paymentGateway.nextCheckoutUrl = 'https://pay.saspay.me/c/abc'
    const { ownerEmail } = await createTestBusiness({ subscriptionStatus: 'ESSAI' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', headers: { cookie }, payload: { plan: 'monthly' } })

    expect(response.statusCode).toBe(202)
    const body = response.json()
    expect(body.pendingPayment).toMatchObject({ status: 'PENDING', checkoutUrl: 'https://pay.saspay.me/c/abc' })
    const row = (
      await testDb().query<{ provider: string; provider_ref: string; status: string }>('SELECT provider, provider_ref, status FROM payments WHERE id = $1', [
        body.pendingPayment.id,
      ])
    ).rows[0]
    expect(row).toEqual({ provider: 'saspay', provider_ref: paymentGateway.nextProviderRef, status: 'PENDING' })
    // Kept with the payment, so a reload can offer the page again while it is pending...
    const listed = await app.inject({ method: 'GET', url: '/api/pro/payments', headers: { cookie } })
    expect(listed.json().payments[0]).toMatchObject({ status: 'PENDING', checkoutUrl: 'https://pay.saspay.me/c/abc' })
    // ...and no longer offered once the payment is settled.
    await testDb().query("UPDATE payments SET status = 'ECHEC' WHERE id = $1", [body.pendingPayment.id])
    const after = await app.inject({ method: 'GET', url: '/api/pro/payments', headers: { cookie } })
    expect(after.json().payments[0].checkoutUrl).toBeNull()
    expect(paymentGateway.lastCollection().customer?.email.toLowerCase()).toBe(ownerEmail.toLowerCase())
    // Starting the collection activates nothing: only SasPay's confirmation does.
    expect(body.subscription.status).toBe('ESSAI')
  })

  // The row has to exist before the provider is called: a callback can arrive before our own HTTP
  // response does, and it needs a row to settle.
  it('records the payment before asking the provider', async () => {
    const { app, paymentGateway } = buildTestApp()
    const { ownerEmail } = await createTestBusiness({ subscriptionStatus: 'ESSAI' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', headers: { cookie }, payload: { plan: 'monthly' } })

    const paymentId = response.json().pendingPayment.id
    const stored = await testDb().query('SELECT 1 FROM payments WHERE id = $1', [paymentId])
    expect(stored.rows).toHaveLength(1)
    expect(paymentGateway.lastCollection().externalId).toBe(paymentId)
  })

  // A deployment with no SasPay credentials must refuse, not grant the subscription for free.
  it('refuses when Mobile Money is not configured', async () => {
    const { app } = buildTestAppWithoutPayments()
    const { businessId, ownerEmail } = await createTestBusiness({ subscriptionStatus: 'ESSAI' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', headers: { cookie }, payload: { plan: 'monthly' } })

    expect(response.statusCode).toBe(503)
    expect(response.json()).toEqual({ error: { code: 'PAYMENTS_NOT_CONFIGURED' } })
    const row = (await testDb().query<{ status: string }>('SELECT status FROM subscriptions WHERE business_id = $1', [businessId])).rows[0]
    expect(row?.status).toBe('ESSAI')
    const payments = await testDb().query('SELECT 1 FROM payments WHERE business_id = $1', [businessId])
    expect(payments.rows).toHaveLength(0)
  })

  // Asking the subscriber to approve two debits for the same period would be the wrong fix for an
  // impatient second click.
  it('refuses a second collection while one is awaiting approval', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness({ subscriptionStatus: 'ESSAI' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', headers: { cookie }, payload: { plan: 'monthly' } })
    const second = await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', headers: { cookie }, payload: { plan: 'monthly' } })

    expect(second.statusCode).toBe(409)
    expect(second.json()).toEqual({ error: { code: 'PAYMENT_ALREADY_PENDING' } })
  })

  // A row a retired provider left PENDING can never settle: nothing asks that provider any more.
  // Counting it as the collection in flight would lock the business out of paying for good.
  it('does not let a payment left pending by a retired provider block a new one', async () => {
    const { app, paymentGateway } = buildTestApp()
    const { ownerEmail, businessId } = await createTestBusiness({ subscriptionStatus: 'ESSAI' })
    const { cookie } = await createOwnerSession(app, ownerEmail)
    await testDb().query(
      `INSERT INTO payments (subscription_id, business_id, provider, provider_ref, amount_xaf, period_label, status, idempotency_key)
       SELECT id, business_id, 'kpay', 'MM-1', 5000, 'old', 'PENDING', $1 FROM subscriptions WHERE business_id = $2`,
      ['old-' + businessId, businessId],
    )

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', headers: { cookie }, payload: { plan: 'monthly' } })

    expect(response.statusCode).toBe(202)
    expect(paymentGateway.collections).toHaveLength(1)
  })

  it('debits the number the caller named rather than the account default', async () => {
    const { app, paymentGateway } = buildTestApp()
    const { ownerEmail } = await createTestBusiness({ subscriptionStatus: 'ESSAI' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    await app.inject({
      method: 'POST',
      url: '/api/pro/subscription/activate',
      headers: { cookie },
      payload: { plan: 'monthly', msisdn: '655 00 11 22' },
    })

    // Normalized to E.164 whatever shape it was typed in.
    expect(paymentGateway.lastCollection().msisdn).toBe('+237655001122')
  })

  // A typo must not quietly become a debit on the account's own number: the payer chose a phone.
  it('refuses a typed number it cannot read instead of falling back to the account number', async () => {
    const { app, paymentGateway } = buildTestApp()
    const { businessId, ownerEmail } = await createTestBusiness({ subscriptionStatus: 'ESSAI' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    for (const msisdn of ['6550011', '237 755 00 11 22', 'abc']) {
      const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', headers: { cookie }, payload: { plan: 'monthly', msisdn } })
      expect(response.statusCode).toBe(400)
      expect(response.json()).toEqual({ error: { code: 'PHONE_INVALID', field: 'msisdn' } })
    }
    expect(paymentGateway.collections).toHaveLength(0)
    const payments = await testDb().query('SELECT 1 FROM payments WHERE business_id = $1', [businessId])
    expect(payments.rows).toHaveLength(0)
  })

  it('gives the payment form the account number to start from', async () => {
    const { app } = buildTestApp()
    const { businessId, ownerEmail } = await createTestBusiness({ subscriptionStatus: 'ESSAI' })
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const expected = (await testDb().query<{ phone: string }>(
      'SELECT COALESCE(u.phone_e164, b.phone_e164) AS phone FROM businesses b JOIN users u ON u.id = b.owner_user_id WHERE b.id = $1',
      [businessId],
    )).rows[0]!.phone

    const response = await app.inject({ method: 'GET', url: '/api/pro/subscription', headers: { cookie } })

    expect(response.json().defaultMsisdn).toBe(expected)
  })

  // The debit goes down the operator's rail, so a number whose operator is not known is a field
  // error rather than a payment sent down a guessed rail.
  it('refuses a number the provider cannot route', async () => {
    const { app, paymentGateway } = buildTestApp()
    paymentGateway.operator = null
    const { businessId, ownerEmail } = await createTestBusiness({ subscriptionStatus: 'ESSAI' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', headers: { cookie }, payload: { plan: 'monthly' } })

    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ error: { code: 'PHONE_INVALID', field: 'msisdn' } })
    // Nothing recorded: the collection was never started.
    const payments = await testDb().query('SELECT 1 FROM payments WHERE business_id = $1', [businessId])
    expect(payments.rows).toHaveLength(0)
  })

  // The attempt is recorded as a failure rather than left PENDING: it will never settle, and
  // discarding the row would make a provider outage invisible in the payment history. It is not
  // one of §10.5's two failed debits, though: nothing was put to the payer, and an outage must not
  // make a business IMPAYE (CONTRIBUTING.md: not every failure is the failure you are counting).
  it('records a provider failure without counting it as a failed debit', async () => {
    const { app, paymentGateway } = buildTestApp()
    paymentGateway.failInitiation = new Error('SasPay is unreachable')
    const { businessId, ownerEmail } = await createTestBusiness({ subscriptionStatus: 'ACTIF' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', headers: { cookie }, payload: { plan: 'monthly' } })

    expect(response.statusCode).toBe(502)
    expect(response.json()).toEqual({ error: { code: 'PAYMENT_INIT_FAILED' } })

    const payment = (
      await testDb().query<{ status: string; failure_code: string | null; receipt_url: string | null }>(
        'SELECT status, failure_code, receipt_url FROM payments WHERE business_id = $1',
        [businessId],
      )
    ).rows[0]
    expect(payment?.status).toBe('ECHEC')
    expect(payment?.failure_code).toBe('PROVIDER_ERROR')
    expect(payment?.receipt_url).toBeNull()

    const subscription = (
      await testDb().query<{ failed_attempts: number }>('SELECT failed_attempts FROM subscriptions WHERE business_id = $1', [businessId])
    ).rows[0]
    expect(subscription?.failed_attempts).toBe(0)
  })

  it('does not make a business IMPAYE after two provider outages in a row', async () => {
    const { app, paymentGateway } = buildTestApp()
    paymentGateway.failInitiation = new Error('SasPay refused the request (HTTP 500)')
    const { businessId, ownerEmail } = await createTestBusiness({ subscriptionStatus: 'ACTIF' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    for (let i = 0; i < 2; i++) {
      const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', headers: { cookie }, payload: { plan: 'monthly' } })
      expect(response.statusCode).toBe(502)
    }

    const subscription = (
      await testDb().query<{ status: string; failed_attempts: number }>('SELECT status, failed_attempts FROM subscriptions WHERE business_id = $1', [businessId])
    ).rows[0]
    expect(subscription).toEqual({ status: 'ACTIF', failed_attempts: 0 })
  })

  it('rejects a plan other than monthly/yearly', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', headers: { cookie }, payload: { plan: 'trial' } })
    expect(response.statusCode).toBe(400)
    expect(response.json()).toEqual({ error: { code: 'INVALID', field: 'plan' } })
  })

  it('blocks a suspended business', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness({ kycStatus: 'SUSPENDU' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', headers: { cookie }, payload: { plan: 'monthly' } })
    expect(response.statusCode).toBe(403)
    expect(response.json()).toEqual({ error: { code: 'READ_ONLY' } })
  })
})

describe('POST /api/pro/subscription/cancel', () => {
  it('cancels an active subscription, freezing previousPlan and accessEndsAt (spec §10.6)', async () => {
    const { app } = buildTestApp()
    const { businessId, ownerEmail } = await createTestBusiness()
    await testDb().query(
      `UPDATE subscriptions SET plan = 'yearly', status = 'ACTIF', current_period_end = now() + interval '1 year' WHERE business_id = $1`,
      [businessId],
    )
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/cancel', headers: { cookie } })
    expect(response.statusCode).toBe(200)
    const body = response.json()
    expect(body.status).toBe('RESILIE')
    expect(body.previousPlan).toBe('yearly')
    expect(body.autoRenew).toBe(false)
    expect(body.accessEndsAt).toBeTruthy()
  })

  it('refuses to cancel a subscription that is not ACTIF', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness({ subscriptionStatus: 'ESSAI' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/cancel', headers: { cookie } })
    expect(response.statusCode).toBe(409)
  })
})

describe('POST /api/pro/subscription/reactivate', () => {
  it('restores the previous plan without a new payment (spec §10.6)', async () => {
    const { app } = buildTestApp()
    const { businessId, ownerEmail } = await createTestBusiness()
    await testDb().query(`UPDATE subscriptions SET status = 'RESILIE', plan = 'monthly', previous_plan = 'yearly' WHERE business_id = $1`, [
      businessId,
    ])
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/reactivate', headers: { cookie } })
    expect(response.statusCode).toBe(200)
    const body = response.json()
    expect(body.status).toBe('ACTIF')
    expect(body.plan).toBe('yearly')
    expect(body.autoRenew).toBe(true)

    const payments = await app.inject({ method: 'GET', url: '/api/pro/payments', headers: { cookie } })
    expect(payments.json().payments).toEqual([])
  })

  it('refuses to reactivate a subscription that is not RESILIE', async () => {
    const { app } = buildTestApp()
    const { ownerEmail } = await createTestBusiness()
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/reactivate', headers: { cookie } })
    expect(response.statusCode).toBe(409)
  })
})

describe('GET /api/pro/payments/:id/receipt', () => {
  /**
   * Settles a payment the way SasPay really does: a signed callback on the webhook, after which the
   * route reads the outcome back from the gateway (here the recording one).
   */
  async function settle(
    app: ReturnType<typeof buildTestApp>['app'],
    gateway: ReturnType<typeof buildTestApp>['paymentGateway'],
    paymentId: string,
    status: 'COMPLETED' | 'FAILED',
  ) {
    // Read from the row rather than hardcoded: the webhook compares SasPay's reported amount
    // against what was actually charged, and that comes from platform_settings.
    const row = (
      await testDb().query<{ amount_xaf: number; provider_ref: string }>('SELECT amount_xaf, provider_ref FROM payments WHERE id = $1', [paymentId])
    ).rows[0]!
    gateway.snapshot = {
      providerRef: row.provider_ref,
      status: status === 'COMPLETED' ? 'paid' : 'failed',
      netAmountXaf: row.amount_xaf,
      feeAmountXaf: 0,
      requestedAmountXaf: row.amount_xaf,
      currency: 'XAF',
      msisdn: null,
      failureCode: status === 'FAILED' ? 'LIMIT_EXCEEDED' : null,
      failureMessage: status === 'FAILED' ? 'PAYER_LIMIT_REACHED' : null,
    }
    const body = JSON.stringify({ event: status === 'COMPLETED' ? 'transaction.success' : 'transaction.failed', data: { id: row.provider_ref } })
    const timestamp = String(Math.floor(Date.now() / 1000))
    return app.inject({
      method: 'POST',
      url: '/api/webhooks/saspay',
      payload: body,
      headers: {
        'content-type': 'application/json',
        'x-webhook-timestamp': timestamp,
        'x-webhook-signature': createHmac('sha256', TEST_SASPAY_WEBHOOK_SECRET).update(`${timestamp}.${body}`, 'utf8').digest('hex'),
      },
    })
  }

  async function aCollection() {
    const { app, paymentGateway } = buildTestApp()
    const { ownerEmail } = await createTestBusiness({ subscriptionStatus: 'ESSAI' })
    const { cookie } = await createOwnerSession(app, ownerEmail)
    const started = await app.inject({
      method: 'POST',
      url: '/api/pro/subscription/activate',
      headers: { cookie },
      payload: { plan: 'monthly' },
    })
    return { app, gateway: paymentGateway, cookie, paymentId: started.json().pendingPayment.id as string }
  }

  it('serves a receipt once the payment has settled (spec §10.5)', async () => {
    const { app, gateway, cookie, paymentId } = await aCollection()
    await settle(app, gateway, paymentId, 'COMPLETED')

    const receipt = await app.inject({ method: 'GET', url: `/api/pro/payments/${paymentId}/receipt`, headers: { cookie } })

    expect(receipt.statusCode).toBe(200)
    // §10.5 asks for a PDF, not a text file.
    expect(receipt.headers['content-type']).toBe('application/pdf')
    expect(receipt.body.startsWith('%PDF-')).toBe(true)
    expect(receipt.headers['content-disposition']).toMatch(/attachment; filename="recu-klnda-.*\.pdf"/)
    // A receipt names a business and the number that was debited, so it must not be cached by a
    // proxy on the way (ASVS L3 V14).
    expect(receipt.headers['cache-control']).toBe('private, no-store')
    expect(receipt.body).toContain('klnda')
  })

  // §17.15: "un paiement en échec n'a pas de reçu".
  it('refuses a receipt for a failed payment', async () => {
    const { app, gateway, cookie, paymentId } = await aCollection()
    await settle(app, gateway, paymentId, 'FAILED')

    const receipt = await app.inject({ method: 'GET', url: `/api/pro/payments/${paymentId}/receipt`, headers: { cookie } })

    expect(receipt.statusCode).toBe(404)
  })

  // Nothing has been paid yet, so there is nothing to receipt.
  it('refuses a receipt while the payment is still pending', async () => {
    const { app, cookie, paymentId } = await aCollection()

    const receipt = await app.inject({ method: 'GET', url: `/api/pro/payments/${paymentId}/receipt`, headers: { cookie } })

    expect(receipt.statusCode).toBe(404)
  })

  it('404s for a payment that does not exist', async () => {
    const { app, cookie } = await aCollection()

    const missing = await app.inject({
      method: 'GET',
      url: '/api/pro/payments/00000000-0000-0000-0000-000000000000/receipt',
      headers: { cookie },
    })

    expect(missing.statusCode).toBe(404)
  })

  // The end-to-end path this release is about: a collection the subscriber approves activates the
  // subscription, and only then.
  it('activates the subscription when the collection settles', async () => {
    const { app, gateway, cookie, paymentId } = await aCollection()
    expect((await app.inject({ method: 'GET', url: '/api/pro/subscription', headers: { cookie } })).json().status).toBe('ESSAI')

    await settle(app, gateway, paymentId, 'COMPLETED')

    const subscription = (await app.inject({ method: 'GET', url: '/api/pro/subscription', headers: { cookie } })).json()
    expect(subscription.status).toBe('ACTIF')
    expect(subscription.nextDueOn).toBeTruthy()
  })
})

// §10.2: "l'essai démarre à la validation du dossier KYC". Opening Mon abonnement while the file was
// under review used to start the trial there and then, and the validation, finding a row already
// there, changed nothing: the days of the review came off the trial.
describe('a business whose file is not validated yet (§10.2)', () => {
  async function pendingBusiness() {
    const { app, paymentGateway } = buildTestApp()
    const { businessId, ownerEmail } = await createTestBusiness({ kycStatus: 'ATTENTE', skipSubscription: true })
    const { cookie } = await createOwnerSession(app, ownerEmail)
    return { app, paymentGateway, businessId, cookie }
  }
  const subscriptionsOf = async (businessId: string) =>
    (await testDb().query<{ trial_started_at: Date | null; trial_ends_at: Date | null }>('SELECT trial_started_at, trial_ends_at FROM subscriptions WHERE business_id = $1', [businessId])).rows

  it('sees when the trial will start, and no trial starts', async () => {
    const { app, businessId, cookie } = await pendingBusiness()

    const response = await app.inject({ method: 'GET', url: '/api/pro/subscription', headers: { cookie } })

    expect(response.statusCode).toBe(200)
    expect(response.json()).toMatchObject({ awaitingValidation: true, plan: 'trial', hasAccess: false, trialLengthDays: 14 })
    expect(await subscriptionsOf(businessId)).toHaveLength(0)
  })

  it('cannot pay before the validation, and nothing is collected', async () => {
    const { app, paymentGateway, businessId, cookie } = await pendingBusiness()

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', headers: { cookie }, payload: { plan: 'monthly' } })

    expect(response.statusCode).toBe(409)
    expect(response.json()).toEqual({ error: { code: 'KYC_NOT_VALIDATED' } })
    expect(await subscriptionsOf(businessId)).toHaveLength(0)
    const payments = await testDb().query('SELECT 1 FROM payments WHERE business_id = $1', [businessId])
    expect(payments.rowCount).toBe(0)
    expect(paymentGateway.collections).toHaveLength(0)
  })

  it('can neither cancel nor reactivate what does not exist', async () => {
    const { app, cookie } = await pendingBusiness()

    for (const url of ['/api/pro/subscription/cancel', '/api/pro/subscription/reactivate']) {
      const response = await app.inject({ method: 'POST', url, headers: { cookie }, payload: { confirmation: 'RESILIER' } })
      expect(response.statusCode, url).toBe(409)
    }
  })

  it('gets the whole trial from the validation, however long the review took', async () => {
    const { app, businessId, cookie } = await pendingBusiness()
    // The owner looks at the screen during the review, as the defect needed, and the review then
    // takes three days: any trial started by that look would have lost them.
    await app.inject({ method: 'GET', url: '/api/pro/subscription', headers: { cookie } })
    await testDb().query(
      `UPDATE subscriptions SET trial_started_at = trial_started_at - interval '3 days', trial_ends_at = trial_ends_at - interval '3 days' WHERE business_id = $1`,
      [businessId],
    )
    const admin = await createAdminSession(app, 'admin')

    const validated = await app.inject({ method: 'POST', url: `/api/admin/businesses/${businessId}/validate`, headers: { cookie: admin.cookie } })

    expect(validated.statusCode).toBe(200)
    const [trial] = await subscriptionsOf(businessId)
    const days = (trial!.trial_ends_at!.getTime() - Date.now()) / 86_400_000
    expect(days).toBeGreaterThan(13.9)
    expect(days).toBeLessThanOrEqual(14)
  })
})

// The review's findings: rows the old fallback already created, in production, before this fix.
describe('subscriptions the old fallback started too early (§10.2)', () => {
  it('cannot pay before validation even with a subscription row already there', async () => {
    const { app, paymentGateway } = buildTestApp()
    // The fixture's default: an ATTENTE business that already has an ESSAI row.
    const { businessId, ownerEmail } = await createTestBusiness({ kycStatus: 'ATTENTE', subscriptionStatus: 'ESSAI' })
    const { cookie } = await createOwnerSession(app, ownerEmail)

    const response = await app.inject({ method: 'POST', url: '/api/pro/subscription/activate', headers: { cookie }, payload: { plan: 'yearly' } })

    expect(response.statusCode).toBe(409)
    expect(response.json()).toEqual({ error: { code: 'KYC_NOT_VALIDATED' } })
    const payments = await testDb().query('SELECT 1 FROM payments WHERE business_id = $1', [businessId])
    expect(payments.rowCount).toBe(0)
    expect(paymentGateway.collections).toHaveLength(0)
  })

  it('restarts a trial begun during the review, at the first validation', async () => {
    const { app } = buildTestApp()
    const { businessId } = await createTestBusiness({
      kycStatus: 'ATTENTE',
      subscriptionStatus: 'ESSAI',
      subscriptionDates: { trialEndsAt: new Date(Date.now() + 9 * 86_400_000) },
    })
    const admin = await createAdminSession(app, 'admin')

    await app.inject({ method: 'POST', url: `/api/admin/businesses/${businessId}/validate`, headers: { cookie: admin.cookie } })

    const row = await testDb().query<{ trial_ends_at: Date }>('SELECT trial_ends_at FROM subscriptions WHERE business_id = $1', [businessId])
    expect((row.rows[0]!.trial_ends_at.getTime() - Date.now()) / 86_400_000).toBeGreaterThan(13.9)
  })

  it('keeps the trial a business already had when it is validated again', async () => {
    const { app } = buildTestApp()
    const { businessId } = await createTestBusiness({
      kycStatus: 'REJETE',
      subscriptionStatus: 'ESSAI',
      subscriptionDates: { trialEndsAt: new Date(Date.now() + 5 * 86_400_000) },
    })
    const admin = await createAdminSession(app, 'admin')
    // It was validated once before, then rejected.
    await testDb().query(`INSERT INTO moderation_log (actor_user_id, action, target_type, target_id, target_label) VALUES ($1, 'validate', 'business', $2, 'Test')`, [admin.id, businessId])

    await app.inject({ method: 'POST', url: `/api/admin/businesses/${businessId}/validate`, headers: { cookie: admin.cookie } })

    const row = await testDb().query<{ trial_ends_at: Date }>('SELECT trial_ends_at FROM subscriptions WHERE business_id = $1', [businessId])
    expect((row.rows[0]!.trial_ends_at.getTime() - Date.now()) / 86_400_000).toBeLessThan(5.1)
  })
})

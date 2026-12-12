import { buildApp, type BuildAppOptions } from '../../src/app.js'
import type { Queryable } from '../../src/db.js'
import { DataUrlImageStore, ObjectImageStore } from '../../src/lib/imageStore.js'
import { InlineKycDocumentStore, ObjectKycDocumentStore } from '../../src/lib/kycDocuments.js'
import { MemoryObjectStore } from './memoryObjectStore.js'
import type { CollectionRequest, CollectionResult, KpayProvider, PaymentGateway, PaymentSnapshot } from '../../src/lib/providers/kpay.js'
import type { OtpProvider, OtpSendRequest, OtpSendResult } from '../../src/lib/otp.js'
import { testDb } from './testDb.js'
import type { GoogleSignIn } from '../../src/routes/googleAuth.js'
import type { CalendarFeature } from '../../src/routes/proCalendar.js'

export class RecordingOtpProvider implements OtpProvider {
  sent: OtpSendRequest[] = []
  /** Channel the fake reports back, so a test can exercise the SMS-fallback bookkeeping. */
  channel: OtpSendResult['channel'] = 'whatsapp'

  async sendCode(request: OtpSendRequest): Promise<OtpSendResult> {
    this.sent.push(request)
    return { channel: this.channel }
  }

  lastCode(): string {
    const last = this.sent.at(-1)
    if (!last) throw new Error('No code was sent')
    return last.code
  }
}

/**
 * The reset e-mails this test queued (routes/auth.ts queues them; the notification worker sends).
 * Read from the notification queue inside the test's transaction, so each test sees only its own.
 */
function queuedResetEmails() {
  async function sent(): Promise<{ to: string; resetUrl: string; ttlMinutes: number; locale: string }[]> {
    const rows = await testDb().query<{ to_address: string; locale: string; payload: { resetUrl: string; ttlMinutes: number } }>(
      "SELECT to_address, locale, payload FROM notifications WHERE template_key = 'password_reset' ORDER BY created_at, id",
    )
    return rows.rows.map((r) => ({ to: r.to_address, locale: r.locale, ...r.payload }))
  }
  return {
    sent,
    async lastResetToken(): Promise<string> {
      const last = (await sent()).at(-1)
      if (!last) throw new Error('No reset email was queued')
      const token = new URL(last.resetUrl).searchParams.get('token')
      if (!token) throw new Error('Reset URL had no token: ' + last.resetUrl)
      return token
    },
  }
}

/**
 * A Mobile Money gateway that records instead of charging.
 *
 * Collections answer 'pending', because that is what a real one does: the subscriber still has to
 * approve the debit on their handset. A fake that answered 'paid' synchronously would let a test
 * pass over the exact bug this replaced — a subscription granted without money moving.
 */
export class RecordingPaymentGateway implements PaymentGateway {
  /** Which provider this stands in for; the SasPay webhook only trusts a 'saspay' gateway. */
  name: 'kpay' | 'saspay' = 'kpay'
  collections: CollectionRequest[] = []
  /** What a collection answers as checkout_url (SasPay on Orange Money). */
  nextCheckoutUrl: string | null = null
  /** The ids getPayment was asked about, so a test can prove the webhook verified. */
  verified: string[] = []
  /** Set to null to simulate a number KPay cannot route. */
  provider: KpayProvider | null = 'MTN_MOMO_CMR'
  /** Set to make initiateCollection throw, for the provider-unreachable path. */
  failInitiation: Error | null = null
  /** What getPayment answers, for the reconciliation path. */
  snapshot: PaymentSnapshot | null = null
  nextProviderRef = 'KPAY-TEST-1'

  async initiateCollection(request: CollectionRequest): Promise<CollectionResult> {
    if (this.failInitiation) throw this.failInitiation
    this.collections.push(request)
    return { providerRef: this.nextProviderRef, kpayId: 'pay_test_1', status: 'pending', alreadyExists: false, checkoutUrl: this.nextCheckoutUrl }
  }

  async getPayment(id: string): Promise<PaymentSnapshot | null> {
    this.verified.push(id)
    return this.snapshot
  }

  async predictProvider(): Promise<KpayProvider | null> {
    return this.provider
  }

  lastCollection(): CollectionRequest {
    const last = this.collections.at(-1)
    if (!last) throw new Error('No collection was initiated')
    return last
  }
}

/** Known secrets so a test can produce a genuinely valid webhook signature. */
export const TEST_KPAY_WEBHOOK_SECRET = 'test-kpay-webhook-secret'
export const TEST_ZINDUA_WEBHOOK_SECRET = 'test-zindua-webhook-secret'
export const TEST_SASPAY_WEBHOOK_SECRET = 'test-saspay-webhook-secret'

/**
 * One trusted proxy, standing in for the deployment's. inject() always connects from 127.0.0.1,
 * so a test gives each simulated client its own address by sending it as the proxy would:
 * the last X-Forwarded-For entry.
 */
export const TEST_TRUSTED_PROXY_HOPS = 1

/** Public base URL of the in-memory public bucket the storage tests use. */
export const TEST_MEDIA_BASE_URL = 'https://media.klnda.test'

/**
 * The file stores a test app uses. Always explicit: left to the environment, a developer whose
 * .env holds R2 credentials would have the suite writing to a real bucket.
 *
 * Without `objectStorage`, files are inlined as data URLs, the local-development behaviour. With
 * it, the real R2-backed stores run against in-memory buckets the test can inspect.
 */
function testStores(objectStorage: boolean) {
  if (!objectStorage) {
    return { imageStore: new DataUrlImageStore(), kycDocumentStore: new InlineKycDocumentStore(), publicBucket: undefined, kycBucket: undefined }
  }
  const publicBucket = new MemoryObjectStore()
  const kycBucket = new MemoryObjectStore()
  return {
    imageStore: new ObjectImageStore(publicBucket, TEST_MEDIA_BASE_URL),
    kycDocumentStore: new ObjectKycDocumentStore(kycBucket),
    publicBucket,
    kycBucket,
  }
}

export function buildTestApp({
  trustedProxyHops = TEST_TRUSTED_PROXY_HOPS,
  originAuthSecret,
  objectStorage = false,
  wrapDb = (db) => db,
  googleSignIn = null,
  calendarFeature = null,
  scheduledTasks = null,
  smsEnabled = true,
  paymentsMode = 'live',
  logStream,
  immediateDelivery = null,
  resetAnswerMs = 0,
}: {
  trustedProxyHops?: number
  originAuthSecret?: string | null
  objectStorage?: boolean
  /** Lets a test make a chosen statement fail, to exercise a failure path with real data. */
  wrapDb?: (db: Queryable) => Queryable
  /** Google sign-in against a fake; explicitly off unless a test asks, whatever the machine's .env says. */
  googleSignIn?: GoogleSignIn | null
  /** Google Calendar sync against fakes; off unless a test asks. */
  calendarFeature?: CalendarFeature | null
  /** POST /internal/tasks/:name with fake tasks; off unless a test asks, whatever the machine's .env says. */
  scheduledTasks?: BuildAppOptions['scheduledTasks']
  /** SMS_ENABLED: on unless a test turns it off, whatever the machine's .env says. */
  smsEnabled?: boolean
  /** PAYMENTS_MODE: live unless a test asks for test mode. */
  paymentsMode?: 'live' | 'test'
  /** Captures the request log instead of printing it. */
  logStream?: { write(line: string): void }
  /** Sending what a request queued, before it answers; off unless a test asks. */
  immediateDelivery?: ((ids: string[]) => Promise<unknown>) | null
  /** The forgot-password route's fixed answer time; none unless a test measures it. */
  resetAnswerMs?: number
} = {}) {
  const otpProvider = new RecordingOtpProvider()
  const paymentGateway = new RecordingPaymentGateway()
  const { imageStore, kycDocumentStore, publicBucket, kycBucket } = testStores(objectStorage)
  const app = buildApp({
    db: wrapDb(testDb()),
    otpProvider,
    paymentGateway,
    imageStore,
    kycDocumentStore,
    webhookSecrets: { kpay: TEST_KPAY_WEBHOOK_SECRET, zindua: TEST_ZINDUA_WEBHOOK_SECRET, saspay: TEST_SASPAY_WEBHOOK_SECRET },
    trustedProxyHops,
    originAuthSecret: originAuthSecret ?? null,
    googleSignIn,
    calendarFeature,
    scheduledTasks,
    smsEnabled,
    paymentsMode,
    logStream,
    immediateDelivery,
    resetAnswerMs,
  })
  return { app, otpProvider, resetEmails: queuedResetEmails(), paymentGateway, publicBucket, kycBucket }
}

/**
 * The same app with no Mobile Money gateway, as a deployment without KPay credentials is.
 *
 * Its own test: a missing gateway must make the endpoint refuse, not fall back to granting the
 * subscription.
 */
export function buildTestAppWithoutPayments() {
  const app = buildApp({
    // Never real messages from a test, whatever the machine's .env says.
    immediateDelivery: null,
    resetAnswerMs: 0,
    db: testDb(),
    otpProvider: new RecordingOtpProvider(),
    paymentGateway: null,
    ...testStores(false),
    webhookSecrets: { kpay: TEST_KPAY_WEBHOOK_SECRET, zindua: TEST_ZINDUA_WEBHOOK_SECRET },
    trustedProxyHops: TEST_TRUSTED_PROXY_HOPS,
    originAuthSecret: null,
    scheduledTasks: null,
  })
  return { app }
}

// light-my-request's inject() exposes parsed Set-Cookie values via response.cookies, but only
// the ones set by *that* response — chaining a login flow across several requests means pulling
// the session cookie out of one response and replaying it as the next request's Cookie header.
export function sessionCookieHeader(response: { cookies: { name: string; value: string }[] }): string {
  const cookie = response.cookies.find((c) => c.name === 'klnda_session')
  if (!cookie) throw new Error('Response did not set the session cookie')
  return `klnda_session=${cookie.value}`
}

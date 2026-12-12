// Whether Mobile Money payments are real or KPay sandbox payments (spec §10.5).
//
// PAYMENTS_MODE=test exists so the client can try subscriptions end to end before going live: KPay's
// sandbox (keys prefixed kpay_test_) moves no money, and its webhooks carry isTest: true. It is a
// deliberate, visible relaxation of the rule "production refuses test traffic" (CONTRIBUTING.md),
// decided by the user on 2026-12-05, bounded three ways:
//   - the mode and the key must agree, or the API refuses to start: test mode with a live key could
//     take real money while the site says it is a test, and live mode with a test key would settle
//     sandbox payments as real ones through the reconciliation, which never sees isTest;
//   - in test mode only test events are accepted, and in live mode only live ones;
//   - the site shows a "test payments" banner wherever a subscription is paid (GET /api/settings/public).
// Going live: PAYMENTS_MODE=live with kpay_live_ keys, and the subscriptions paid during the test
// period reset (docs/klnda-spec.md §10.5).

export type PaymentsMode = 'live' | 'test'

/** PAYMENTS_MODE: "live" (the default) or "test". Anything else refuses to start. */
export function parsePaymentsMode(raw: string | undefined): PaymentsMode {
  const value = raw?.trim()
  if (!value || value === 'live') return 'live'
  if (value === 'test') return 'test'
  throw new Error(`PAYMENTS_MODE must be "live" or "test", got ${value}`)
}

/**
 * Refuses a payment key that does not match the mode. Outside production a key of either kind is
 * accepted, so the sandbox stays usable in development whatever the mode says.
 *
 * KPay keys are kpay_test_/kpay_live_, SasPay keys sk_test_/sk_live_.
 */
export function assertKeyMatchesMode(apiKey: string, mode: PaymentsMode, isProduction: boolean, provider: 'kpay' | 'saspay' = 'kpay'): void {
  if (!isProduction) return
  const [testPrefix, livePrefix, variable] =
    provider === 'saspay' ? ['sk_test_', 'sk_live_', 'SASPAY_API_KEY'] : ['kpay_test_', 'kpay_live_', 'KPAY_API_KEY']
  if (mode === 'test' && !apiKey.startsWith(testPrefix)) {
    throw new Error(`PAYMENTS_MODE is "test" but ${variable} is not a ${testPrefix} key: real money could move while the site says it is a test.`)
  }
  if (mode === 'live' && !apiKey.startsWith(livePrefix)) {
    throw new Error(`PAYMENTS_MODE is "live" but ${variable} is not a ${livePrefix} key: sandbox payments would be settled as real ones.`)
  }
}

/**
 * Whether a payment event of this kind may settle anything here. Outside production both are
 * accepted (development uses the sandbox). In production, only the kind the mode allows; an event
 * that does not say (isTest null) counts as live, the kind that could carry real money.
 */
export function acceptsPaymentEvent(isTest: boolean | null, mode: PaymentsMode, isProduction: boolean): boolean {
  if (!isProduction) return true
  return mode === 'test' ? isTest === true : isTest !== true
}

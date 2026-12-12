// Whether Mobile Money payments are real or SasPay sandbox payments (spec §10.5).
//
// PAYMENTS_MODE=test exists so the client can try subscriptions end to end before going live:
// SasPay's sandbox (keys prefixed sk_test_) moves no money. It is a deliberate, visible relaxation
// of the rule "production refuses test traffic" (CONTRIBUTING.md), decided by the user on
// 2026-12-05, bounded three ways:
//   - in production the mode and the key must agree, or payments are switched off: test mode with a
//     live key could take real money while the site says it is a test, and live mode with a test key
//     would settle sandbox payments as real ones;
//   - SasPay's sandbox and live environments are separate, and every payment is read back through
//     the configured key before it settles (routes/webhooks.ts), so in production, where the key
//     must match the mode, each mode settles its own kind only (outside production any key is
//     accepted: a staging deployment with a live key would record real payments as test ones);
//   - the site shows a "test payments" banner wherever a subscription is paid (GET /api/settings/public),
//     and every payment taken in test mode is marked is_test.
// Going live: PAYMENTS_MODE=live with an sk_live_ key, and the subscriptions paid during the test
// period end (lib/jobs/endTestPeriod.ts, docs/klnda-spec.md §10.5).

export type PaymentsMode = 'live' | 'test'

/** PAYMENTS_MODE: "live" (the default) or "test". Anything else refuses to start. */
export function parsePaymentsMode(raw: string | undefined): PaymentsMode {
  const value = raw?.trim()
  if (!value || value === 'live') return 'live'
  if (value === 'test') return 'test'
  throw new Error(`PAYMENTS_MODE must be "live" or "test", got ${value}`)
}

/**
 * Refuses a SasPay key that does not match the mode. Outside production a key of either kind is
 * accepted, so the sandbox stays usable in development whatever the mode says.
 */
export function assertKeyMatchesMode(apiKey: string, mode: PaymentsMode, isProduction: boolean): void {
  if (!isProduction) return
  if (mode === 'test' && !apiKey.startsWith('sk_test_')) {
    throw new Error('PAYMENTS_MODE is "test" but SASPAY_API_KEY is not a sk_test_ key: real money could move while the site says it is a test.')
  }
  if (mode === 'live' && !apiKey.startsWith('sk_live_')) {
    throw new Error('PAYMENTS_MODE is "live" but SASPAY_API_KEY is not a sk_live_ key: sandbox payments would be settled as real ones.')
  }
}

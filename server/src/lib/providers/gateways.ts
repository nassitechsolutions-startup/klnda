/**
 * The Mobile Money gateway this deployment can use, from its configuration.
 *
 * One function for the API and the scheduled reconciliation, so the two cannot disagree about
 * whether payments are on (CONTRIBUTING.md: a rule expressed twice drifts).
 *
 * No SASPAY_API_KEY, or a key that does not match PAYMENTS_MODE in production
 * (lib/paymentsMode.ts), means no gateway: payments are refused (503), never granted for free.
 */
import { assertKeyMatchesMode, type PaymentsMode } from '../paymentsMode.js'
import type { PaymentGateway } from './paymentGateway.js'
import { SaspayClient } from './saspay.js'

export interface GatewayConfig {
  mode: PaymentsMode
  isProduction: boolean
  saspay: { apiKey?: string; baseUrl?: string }
}

export interface ConfiguredGateway {
  gateway: PaymentGateway | undefined
  /** Why a configured key was not used. Undefined when there is no problem. */
  problem: string | undefined
}

export function configuredGateway(config: GatewayConfig): ConfiguredGateway {
  const { apiKey, baseUrl } = config.saspay
  if (!apiKey) return { gateway: undefined, problem: undefined }
  try {
    assertKeyMatchesMode(apiKey, config.mode, config.isProduction)
  } catch (err) {
    return { gateway: undefined, problem: err instanceof Error ? err.message : String(err) }
  }
  return { gateway: new SaspayClient({ apiKey, baseUrl }), problem: undefined }
}

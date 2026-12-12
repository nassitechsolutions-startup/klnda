/**
 * Which Mobile Money gateways this deployment can use, from its configuration.
 *
 * One function for the API and the scheduled reconciliation, so the two cannot disagree about
 * which provider is live (CONTRIBUTING.md: a rule expressed twice drifts).
 *
 *  - `collector` is the gateway new payments go through: SasPay when SASPAY_API_KEY is set (it
 *    replaces KPay), KPay otherwise. A SasPay key that does not match PAYMENTS_MODE gives no
 *    collector at all rather than a silent fall back to KPay.
 *  - `reconcilers` are every gateway whose rows can still be pending: SasPay, and KPay too while
 *    its keys are configured, so collections KPay started before the switch still settle.
 *
 * A key that does not match PAYMENTS_MODE (lib/paymentsMode.ts) excludes that gateway and is
 * reported in `problems`; it never turns into a client that could settle the wrong kind of payment.
 */
import { assertKeyMatchesMode, type PaymentsMode } from '../paymentsMode.js'
import { KpayClient, type PaymentGateway } from './kpay.js'
import { SaspayClient } from './saspay.js'

export interface GatewayConfig {
  mode: PaymentsMode
  isProduction: boolean
  kpay: { apiKey?: string; secretKey?: string; baseUrl?: string }
  saspay?: { apiKey?: string; baseUrl?: string }
}

export interface ConfiguredGateways {
  collector: PaymentGateway | undefined
  reconcilers: PaymentGateway[]
  /** Why a configured gateway was left out. Empty when every configured key is usable. */
  problems: string[]
}

export function configuredGateways(config: GatewayConfig): ConfiguredGateways {
  const problems: string[] = []
  const usable = (apiKey: string, provider: 'kpay' | 'saspay'): boolean => {
    try {
      assertKeyMatchesMode(apiKey, config.mode, config.isProduction, provider)
      return true
    } catch (err) {
      problems.push(err instanceof Error ? err.message : String(err))
      return false
    }
  }

  const saspayKey = config.saspay?.apiKey
  const saspay = saspayKey && usable(saspayKey, 'saspay') ? new SaspayClient({ apiKey: saspayKey, baseUrl: config.saspay?.baseUrl }) : undefined

  const { apiKey: kpayKey, secretKey: kpaySecret, baseUrl: kpayBaseUrl } = config.kpay
  const kpay = kpayKey && kpaySecret && usable(kpayKey, 'kpay') ? new KpayClient({ apiKey: kpayKey, secretKey: kpaySecret, baseUrl: kpayBaseUrl }) : undefined

  return {
    // A SasPay key, even an unusable one, means SasPay is the provider: KPay must not take over.
    collector: saspayKey ? saspay : kpay,
    reconcilers: [saspay, kpay].filter((g): g is SaspayClient | KpayClient => g !== undefined),
    problems,
  }
}

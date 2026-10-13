export type MessagingDelivery = 'live' | 'console'

/**
 * Whether outbound messages actually leave the process.
 *
 * Production is always 'live'. Everywhere else the default is 'console' **even when the provider
 * API keys are present**, because the alternative is that running the dev server or a one-off
 * script texts a real phone and spends a metered WhatsApp allowance. Opting in per command is
 * cheap; discovering after the fact that a test run messaged a client is not.
 *
 * Kept as a pure function, separate from env.ts, so the rule is testable without a database URL
 * or any other environment the config module demands at import time.
 */
export function resolveMessagingDelivery(raw: string | undefined, isProduction: boolean): MessagingDelivery {
  if (isProduction) return 'live'
  const value = raw && raw.length > 0 ? raw : 'console'
  if (value !== 'live' && value !== 'console') {
    throw new Error(`MESSAGING_DELIVERY must be "live" or "console", got ${value}`)
  }
  return value
}

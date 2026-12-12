import { describe, expect, it } from 'vitest'
import { configuredGateways } from '../../../src/lib/providers/gateways.js'
import { unavailableReason, type TaskConfig } from '../../../src/lib/scheduled/tasks.js'

const KPAY = { apiKey: 'kpay_live_a', secretKey: 's' }
const SASPAY = { apiKey: 'sk_live_a' }

describe('configuredGateways', () => {
  it('collects through SasPay and still reconciles KPay rows while KPay keys remain', () => {
    const { collector, reconcilers, problems } = configuredGateways({ mode: 'live', isProduction: true, kpay: KPAY, saspay: SASPAY })
    expect(collector?.name).toBe('saspay')
    expect(reconcilers.map((g) => g.name)).toEqual(['saspay', 'kpay'])
    expect(problems).toEqual([])
  })

  it('collects through KPay when SasPay is not configured', () => {
    const { collector, reconcilers } = configuredGateways({ mode: 'live', isProduction: true, kpay: KPAY })
    expect(collector?.name).toBe('kpay')
    expect(reconcilers.map((g) => g.name)).toEqual(['kpay'])
  })

  // The replaced provider must not quietly take payments back because the new key is wrong.
  it('takes no payment at all when the SasPay key does not match the mode, rather than falling back to KPay', () => {
    const { collector, reconcilers, problems } = configuredGateways({ mode: 'live', isProduction: true, kpay: KPAY, saspay: { apiKey: 'sk_test_a' } })
    expect(collector).toBeUndefined()
    expect(reconcilers.map((g) => g.name)).toEqual(['kpay'])
    expect(problems.join()).toMatch(/SASPAY_API_KEY is not a sk_live_ key/)
  })

  it('leaves out a KPay key of the wrong kind without blocking SasPay', () => {
    const { collector, reconcilers, problems } = configuredGateways({
      mode: 'live',
      isProduction: true,
      kpay: { apiKey: 'kpay_test_a', secretKey: 's' },
      saspay: SASPAY,
    })
    expect(collector?.name).toBe('saspay')
    expect(reconcilers.map((g) => g.name)).toEqual(['saspay'])
    expect(problems).toHaveLength(1)
  })

  it('accepts either kind of key outside production', () => {
    const { collector } = configuredGateways({ mode: 'live', isProduction: false, kpay: {}, saspay: { apiKey: 'sk_test_a' } })
    expect(collector?.name).toBe('saspay')
  })
})

describe('the scheduled payments task', () => {
  const base = {
    storage: () => undefined,
    messaging: {} as TaskConfig['messaging'],
    calendar: () => undefined,
    isProduction: true,
  } as unknown as TaskConfig

  it('runs on a SasPay-only deployment', () => {
    expect(unavailableReason('payments', { ...base, kpay: { mode: 'live' }, saspay: SASPAY } as TaskConfig)).toBeUndefined()
  })

  it('says why when the only key does not match the mode', () => {
    expect(unavailableReason('payments', { ...base, kpay: { mode: 'test' }, saspay: SASPAY } as TaskConfig)).toMatch(/sk_test_/)
  })
})

import { describe, expect, it } from 'vitest'
import { configuredGateway } from '../../../src/lib/providers/gateways.js'
import { unavailableReason, type TaskConfig } from '../../../src/lib/scheduled/tasks.js'

describe('configuredGateway', () => {
  it('uses SasPay when its key matches the mode', () => {
    expect(configuredGateway({ mode: 'live', isProduction: true, saspay: { apiKey: 'sk_live_a' } }).gateway?.name).toBe('saspay')
    expect(configuredGateway({ mode: 'test', isProduction: true, saspay: { apiKey: 'sk_test_a' } }).gateway?.name).toBe('saspay')
  })

  // No key, no payments: refused (503), never granted for free.
  it('gives no gateway without a key', () => {
    expect(configuredGateway({ mode: 'live', isProduction: true, saspay: {} })).toEqual({ gateway: undefined, problem: undefined })
  })

  it('gives no gateway, and says why, when the key does not match the mode in production', () => {
    const live = configuredGateway({ mode: 'live', isProduction: true, saspay: { apiKey: 'sk_test_a' } })
    expect(live.gateway).toBeUndefined()
    expect(live.problem).toMatch(/not a sk_live_ key/)
    const test = configuredGateway({ mode: 'test', isProduction: true, saspay: { apiKey: 'sk_live_a' } })
    expect(test.gateway).toBeUndefined()
    expect(test.problem).toMatch(/real money/)
  })

  it('accepts either kind of key outside production', () => {
    expect(configuredGateway({ mode: 'live', isProduction: false, saspay: { apiKey: 'sk_test_a' } }).gateway?.name).toBe('saspay')
  })
})

describe('the scheduled payments task', () => {
  const base = {
    storage: () => undefined,
    messaging: {} as TaskConfig['messaging'],
    calendar: () => undefined,
    isProduction: true,
  } as unknown as TaskConfig

  it('runs with a SasPay key that matches the mode', () => {
    expect(unavailableReason('payments', { ...base, payments: { mode: 'live' }, saspay: { apiKey: 'sk_live_a', baseUrl: undefined } })).toBeUndefined()
  })

  it('refuses without a key, and says why', () => {
    expect(unavailableReason('payments', { ...base, payments: { mode: 'live' }, saspay: { apiKey: undefined, baseUrl: undefined } })).toMatch(/SASPAY_API_KEY/)
  })

  it('refuses a key of the wrong kind, and says why', () => {
    expect(unavailableReason('payments', { ...base, payments: { mode: 'test' }, saspay: { apiKey: 'sk_live_a', baseUrl: undefined } })).toMatch(/real money/)
  })
})

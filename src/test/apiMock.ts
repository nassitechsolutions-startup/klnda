/**
 * A fake for the klnda API, routed by pathname.
 *
 * Tests here drive real components against `fetch`, so the boundary they stub is the network, not
 * the lib/*Api modules. Stubbing those instead would mean never exercising apiFetch's own
 * behaviour — credentials, the `{error:{code}}` parsing, the empty-body rule — which is exactly
 * the layer most likely to break.
 *
 * The same shape already existed, copied, in fifteen test files. New tests use this one; the older
 * copies are left alone rather than migrated in a feature change.
 */
import { vi } from 'vitest'
import type { PublicSettings } from '@/lib/settingsApi'

export interface MockRequest {
  search: string
  method: string
  body: unknown
}

export type MockRouteHandler = (info: MockRequest) => Response

export function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

/** 204 has no body, which apiFetch must not try to parse. */
export function emptyResponse(): Response {
  return new Response(null, { status: 204 })
}

/**
 * An unmatched path throws rather than returning 404. A component quietly calling an endpoint the
 * test never anticipated is a finding, not a condition to tolerate.
 */
export function mockApi(handlers: Record<string, MockRouteHandler>) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input.toString())
    const handler = handlers[url.pathname]
    if (!handler) throw new Error(`Unhandled request in test: ${url.pathname}`)
    const body: unknown = init?.body ? JSON.parse(init.body as string) : undefined
    return handler({ search: url.search, method: init?.method ?? 'GET', body })
  })
}

/** The shape of GET /api/settings/public, with the values the back-office ships by default. */
export const DEFAULT_PUBLIC_SETTINGS: PublicSettings = {
  pricing: { monthlyXaf: 5000, yearlyXaf: 50000, yearlyDiscountPct: 17 },
  trial: { length: 14, unit: 'days' },
  contact: { phone: '+237 6 55 41 20 08', email: 'bonjour@klnda.cm', address: 'Rue Njo-Njo, Bonapriso, Douala' },
  platformStatus: 'normal',
  maintenanceMessage: null,
  maintenanceEta: null,
}

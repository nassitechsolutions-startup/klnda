import type { FetchLike } from '../../../src/lib/providers/types.js'

export interface RecordedCall {
  url: string
  method: string
  headers: Record<string, string>
  body: unknown
}

export interface FakeResponse {
  status: number
  body?: unknown
  /** Returned verbatim instead of JSON, to exercise the unparseable-payload path. */
  rawBody?: string
}

/**
 * A `fetch` stand-in that records every call and replays a queued response per call. Keeping the
 * providers on an injected fetch is what makes them unit-testable at all: no network, no server,
 * and the exact request shape sent to MboaSMS and Zindua is asserted rather than assumed.
 */
export function fakeFetch(responses: (FakeResponse | Error)[]): FetchLike & { calls: RecordedCall[] } {
  const calls: RecordedCall[] = []
  let index = 0

  const impl = (async (url, init) => {
    calls.push({
      url,
      method: init.method,
      headers: init.headers,
      body: init.body ? JSON.parse(init.body) : undefined,
    })
    const next = responses[index++]
    if (next === undefined) throw new Error(`fakeFetch ran out of queued responses at call ${index}`)
    if (next instanceof Error) throw next
    const raw = next.rawBody ?? (next.body === undefined ? '' : JSON.stringify(next.body))
    return {
      ok: next.status >= 200 && next.status < 300,
      status: next.status,
      text: async () => raw,
    }
  }) as FetchLike & { calls: RecordedCall[] }

  impl.calls = calls
  return impl
}

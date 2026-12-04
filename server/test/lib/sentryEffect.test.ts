import Fastify from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { ApiError } from '../../src/lib/errors.js'
import { initSentry, Sentry } from '../../src/lib/sentry.js'

// "A plugin that is registered is not a plugin that runs": these start the real SDK with the real
// options (initSentry), replace only the network, and read what would actually have been sent.
const sent: string[] = []

beforeAll(() => {
  const transport = (options: Parameters<typeof Sentry.createTransport>[0]) =>
    Sentry.createTransport(options, async (request) => {
      sent.push(typeof request.body === 'string' ? request.body : new TextDecoder().decode(request.body))
      return { statusCode: 200 }
    })
  const started = initSentry({ SENTRY_DSN: 'https://public@o1.ingest.de.sentry.io/1', NODE_ENV: 'test' }, transport)
  expect(started).toBe(true)
})

afterAll(async () => {
  await Sentry.close(2000)
})

/** The error events sent since `before`: other envelopes (session updates, client reports) carry no error. */
async function sentSince(before: number): Promise<string[]> {
  await Sentry.flush(2000)
  return sent.slice(before).filter((envelope) => envelope.includes('"type":"event"'))
}

describe('what reaches Sentry', () => {
  it('scrubs a captured error before it leaves: no contact details, no extra, no variables', async () => {
    const before = sent.length
    Sentry.captureException(new Error('duplicate key for aicha@exemple.cm, phone +237 655 00 10 01'), {
      extra: { body: { password: 'hunter2hunter2' } },
      user: { email: 'aicha@exemple.cm', ip_address: '102.244.1.7' },
    })

    const payloads = await sentSince(before)
    expect(payloads).toHaveLength(1)
    expect(payloads[0]).toContain('duplicate key for <email>, phone <digits>')
    expect(payloads[0]).not.toMatch(/aicha@exemple|hunter2|102\.244|655 00 10/)
    // No source code around the frames: the SDK default sent this very test's line, which holds the
    // address, and in production it would send the server's code before the code is delivered.
    expect(payloads[0]).not.toContain('context_line')
    // And nothing else that left with it (session updates, client reports) carries any of it either.
    for (const envelope of sent.slice(before)) expect(envelope).not.toMatch(/aicha@exemple|hunter2|102\.244|655 00 10/)
  })
})

describe('which API errors are reported', () => {
  // The same classification the API answers with (lib/errorStatus.ts): only server faults.
  async function hit(handler: () => never): Promise<number> {
    const app = Fastify()
    app.setErrorHandler((err, _request, reply) => {
      reply.code(err instanceof ApiError ? err.statusCode : err instanceof z.ZodError ? 400 : 500).send({})
    })
    app.get('/boom', handler)
    const before = sent.length
    await app.inject({ method: 'GET', url: '/boom' })
    await app.close()
    return (await sentSince(before)).length
  }

  it('does not report a refused request: a validation error or an API refusal', async () => {
    expect(await hit(() => z.object({ email: z.string() }).parse({}) as never)).toBe(0)
    expect(await hit(() => { throw new ApiError(409, 'EMAIL_TAKEN') })).toBe(0)
  })

  it('reports a server fault', async () => {
    expect(await hit(() => { throw new Error('database unreachable') })).toBe(1)
  })
})

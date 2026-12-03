# Outbound messaging providers

Implements the delivery side of the notification matrix in `docs/klnda-spec.md` §15, plus the
phone-verification channel of §6.3.1.

| Channel | Provider | Docs |
| --- | --- | --- |
| SMS | MboaSMS | <https://mboasms.com/api-docs> |
| WhatsApp | Zindua | <https://zindua.run/developers> |
| E-mail | Zindua | <https://zindua.run/developers> |

## Layout

- `types.ts` — shared channel/locale vocabulary, `MessagingError`, and the request timeout helper.
  `MessagingError.fallbackEligible` is the single place that decides whether a failure is worth
  retrying on another channel.
- `zindua.ts` — one client for both Zindua channels, since the provider exposes a single
  `POST /api/v1/send` endpoint switched by a `channel` field.
- `mboaSms.ts` — SMS client.
- `otpRouting.ts` — the WhatsApp-first policy and its SMS fallback, plus an SMS-only variant.
- `zinduaEmail.ts` — the `EmailProvider` implementation.

Clients take an injected `fetch` and never import `env.ts`, so they are unit-testable without a
database, a network, or a running server. Wiring happens once, in `src/server.ts`.

## Message copy lives in provider templates, not in this code

Zindua addresses content by template slug, with one slug per language version. The spec's
`template_key` column therefore maps one-to-one onto a Zindua slug, and the server sends a slug
plus variables rather than any user-facing text. The `fr` and `en` versions of every template
must exist in the Zindua dashboard before the matching notification is enabled.

SMS is the exception: MboaSMS has no template concept, so the body is sent inline and the copy
lives in `otpRouting.ts`. Two constraints apply to it. MboaSMS normalises every message to the
GSM 7-bit alphabet, which keeps French accents but strips emoji and the euro sign. And billing
counts 160 characters as one SMS, then 153-character increments, so the copy is kept to a single
segment.

## Two documented departures from §15

**1. The SMS fallback is not driven by a delivery receipt.**

§15 point 2 arms the SMS fallback when no WhatsApp delivery acknowledgement arrives within 120
seconds. Zindua's webhook emits `email.delivered` and `email.failed` only; there is no WhatsApp
delivery event to wait for. The fallback therefore triggers on:

- an API error, including HTTP 422 "WhatsApp not connected", HTTP 403 plan limit and HTTP 402 account out of credit,
- HTTP 429 rate limiting,
- any 5xx,
- a transport error,
- a request timeout, `MESSAGING_TIMEOUT_MS`, default 10 s.

The guarantee that §15 point 3 actually cares about still holds: the client receives one message
in the normal case and never zero in the degraded one, and a WhatsApp failure surfaces no error
to either party. What changes is the trigger, and the delay before the fallback fires is far
shorter than 120 seconds rather than longer.

A misconfiguration is deliberately *not* fallback-eligible. HTTP 400, 401 and 404 mean a bad key,
a malformed body or an unknown template slug. Routing around those would leave WhatsApp
permanently dead while every message still arrived by SMS, hiding the fault indefinitely.

**2. Idempotency is only enforced upstream on SMS.**

MboaSMS accepts an `Idempotency-Key` header, so the queue's logical key suffixed by channel is
passed straight through and the provider refuses a duplicate. Zindua accepts no such header, so
on the WhatsApp side the guarantee rests on our own side only. For phone verification that is the
database resend lock in `routes/auth.ts`. The notification queue will need the same property
when it lands.

## Configuration

See `server/.env.example`. The two API keys are required in production: `src/server.ts` refuses
to start without them rather than falling back to the console providers, because an OTP that only
reaches the server log is not a second factor and a reset link nobody receives locks every user
out.

`OTP_PRIMARY_CHANNEL` switches between the spec's WhatsApp-first routing and SMS-only, for an
environment where the WhatsApp channel is not connected yet. It is a configuration change, not a
code change.

## Observed behaviour, not documented behaviour

The error classification in `zindua.ts` was first written from the published docs, then corrected
against the live API. Four things the docs did not say:

| Situation | HTTP | Provider code |
| --- | --- | --- |
| Template slug absent from the project | 404 | `TEMPLATE_NOT_FOUND` |
| Destination not in E.164 | 400 | `INVALID_PHONE` |
| No e-mail provider connected to the project | 422 | `EMAIL_SERVICE_NOT_CONFIGURED` |

The error body is `{ code, error, hint, context }`, not the `{ error: { code } }` shape klnda's
own API uses, and a 404 helpfully returns `availableTemplateSlugs`.

Two consequences shaped the code:

1. **A known-permanent provider code beats the HTTP status.** Pinning the code as well means a
   provider that one day answered a missing template with a 503 could not turn a
   misconfiguration into an endless retry.
2. **Nothing is fallback-eligible on the e-mail channel.** `EMAIL_SERVICE_NOT_CONFIGURED` arrives
   as a 422, the same status that on WhatsApp legitimately means "fall back to SMS". There is no
   second e-mail transport, so treating it as retryable would have the queue hammering a provider
   that cannot deliver until a human connects one.

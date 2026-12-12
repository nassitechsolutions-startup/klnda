# Contributing to klnda

The rules every change to this repository follows: the stack, the security baseline, the quality
and testing bar, and how changes reach `main`. Read it before making a change. Where it and the
code disagree, raise it: one of the two is wrong.

## Stack

- **Frontend**: React + TypeScript + Vite, deployed as static files.
- **Styling**: Tailwind CSS v4 (`@tailwindcss/vite`). Don't introduce a second styling approach
  (CSS-in-JS, another CSS framework).
- **Components**: the shadcn/ui approach for interactive primitives (Button, Input, Dialog, …):
  their source lives in `src/components/ui/`, copied in and fully owned rather than installed as a
  styled library, built on Radix UI for accessibility, keyboard and focus behaviour, and restyled
  with klnda's own tokens from `src/styles/theme.css`. Prebuilt styled libraries (MUI, Chakra,
  Ant Design, Mantine) were rejected: their visual identity would fight the klnda design system.
  `components.json` and the `@/*` alias make `npx shadcn add <component>` work.
- **Backend**: a Fastify (Node) API in `server/`, against Neon (Postgres 18, AWS `eu-central-1`).
  Authentication is built in the API itself, per `docs/klnda-spec.md` §6: e-mail and password,
  phone OTP over WhatsApp with SMS fallback, hashed codes, server-side sessions, and admin-issued
  temporary passwords. Off-the-shelf auth services were rejected because their built-in flows
  cover neither the WhatsApp/SMS OTP nor the temporary passwords.
- **File storage**: Cloudflare R2. A public bucket for logos and banners, a private one for the
  KYC documents, read only through short-lived signed URLs (`server/README.md`).
- **Notifications**: SMS through MboaSMS; WhatsApp and transactional e-mail through Zindua. Both
  are reached through the clients in `server/src/lib/providers/`, whose README records where the
  providers force a departure from `docs/klnda-spec.md` §15. Routing is WhatsApp first with an
  automatic SMS fallback, selectable by configuration (`OTP_PRIMARY_CHANNEL`).
- **Payments**: Mobile Money (MTN MoMo, Orange Money) through SasPay (spec §10.5). A payment is
  settled only after the API verifies its status and amount with SasPay.
- **Product specification**: `docs/klnda-spec.md` is the normative source for business logic,
  database schema and copy. When it conflicts with a mockup, the spec wins; where the spec is
  silent, the mockup is authoritative.
- **i18n**: French is the default locale and English is fully supported (`users.locale`). UI copy
  ships in both languages.

## Language: English in code

All code is written in English: identifiers, comments, commit messages, log messages, error
messages returned by the code, and code-level documentation. User-facing UI text is the only
exception, and it lives in the locale files (`src/i18n/locales/{fr,en}.json`).

## Security baseline: OWASP ASVS Level 3

Every part of the system (frontend, API, database access, configuration) is designed and reviewed
against the **OWASP Application Security Verification Standard v5.0.0, Level 3**, for the whole
life of the project. Reference: https://github.com/OWASP/ASVS

### How to apply it

- Before implementing anything security-relevant (authentication, sessions, access control,
  input validation and encoding, secrets, cryptography, API design, error handling, logging, file
  handling, database access), check it against the relevant ASVS L3 requirements.
- **When in doubt, ask.** A security decision that is ambiguous, involves a real trade-off (user
  experience, cost or complexity against security), or needs an organisational process rather than
  code (independent audits, penetration tests, managed key storage) is raised, not guessed or
  silently downgraded.
- Never weaken or skip a security control to make something work faster without saying so.
- Secrets (database connection strings, API keys, signing secrets) are never committed. They live
  in environment variables or a secret manager; `.env*` files stay gitignored.

### Priority ASVS chapters for this stack

- **V1, Encoding and sanitisation**: validate all input, encode all output. React escapes by
  default; treat `dangerouslySetInnerHTML`, dynamic URLs and every SQL statement as high risk.
  SQL is always parameterised.
- **V2, Validation and business logic**: validation is enforced in the API. Client-side checks
  are a courtesy, never a control.
- **V3, Web frontend security**: Content Security Policy, security headers, clickjacking
  protection, no tokens or personal data in `localStorage`/`sessionStorage` without a documented
  reason.
- **V4, API**: every endpoint authenticates and authorises the call in the API. Never rely on the
  frontend hiding a button.
- **V6, Authentication**: per-identity throttling with lockout, equal timing for unknown and wrong
  credentials, secure password policy, OTP codes stored hashed.
- **V7, Session management**: absolute and idle expiry checked on every lookup, in the query;
  every other session ended on a credential change.
- **V8, Authorisation**: access control enforced in the API and in query scoping, in addition to
  anything the UI does.
- **V11, Cryptography**: only vetted libraries and platform mechanisms, no custom crypto, keys
  managed and rotated.
- **V13, Configuration**: least-privilege database roles and storage tokens, no debug or test
  endpoints reachable in production.
- **V14, Data protection**: minimise personal data, TLS everywhere, encryption at rest, no
  sensitive data in logs or error messages, a retention limit on anything personal.

Some ASVS L3 requirements are organisational (audits, formal penetration tests). Those are
flagged rather than marked as done.

## Security comes first

The baseline above says which standard applies. This section says how to work, and it outranks
velocity, scope and elegance. When a security control conflicts with a deadline, a simpler design
or a nicer flow, the control wins, or the conflict is raised. It is never resolved silently in
favour of shipping.

**Think about the attack while writing the feature.** For every piece of code that touches data or
money, answer these before it is written:

- Who is allowed to do this, and where is that enforced in the API?
- What does an attacker who already has a valid session, or a stolen one, get out of this?
- What happens if this is called a thousand times a second, out of order, or twice at once?
- What does the failure path grant? A control that fails open is not a control.

### Rules learned from real defects

Each of these was found in this codebase after the code looked finished. Treat them as a checklist.

- **A schema table is not an implementation.** If the spec or the schema implies a control, look
  for its *use* before believing it exists.
- **A global rate limit is not an authentication control.** Authentication needs its own
  per-identity throttle with a lockout.
- **Client-side expiry is not expiry.** A cookie `maxAge` is an instruction to a browser. Expiry
  belongs in the query.
- **Changing a password must end every other session**, for every credential change.
- **Equal answers are not enough; equal timing matters too.** Do the hash comparison whether or not
  the account exists.
- **A plugin that is registered is not a plugin that runs.** Assert the effect (a header, a 429),
  never the configuration.
- **Library defaults are written for someone else's application.** Read what a default expands to
  before trusting it.
- **A header anyone can send is not an identity.** The client address comes from a configured
  number of trusted proxies, never from the whole `X-Forwarded-For` header.
- **A status is not an entitlement.** Derive access from the dates that bound it; scheduled jobs
  make the status true but never grant anything.
- **A counter is not a deadline.** If a state is reached by the passage of time, something has to
  watch the clock.
- **A rule expressed twice drifts.** When a rule must live in two places, a test drives every case
  through both and fails when they disagree.
- **Not every failure is the failure you are counting.** Check that what you increment is what the
  rule is about.

### Money and provider callbacks

- Never record a payment as settled on anything but the provider's own confirmation.
- A deployment without payment credentials refuses to take payments (503), and never falls back to
  granting what was supposed to be paid for.
- Webhooks authenticate by signature over the exact bytes received, compared in constant time, and
  fail closed, including when the secret is not configured.
- Idempotency is enforced in the database (a unique key, or a conditional `UPDATE … WHERE status =
  …`), never by reading first and writing after.
- An unrecognised provider status is treated as the state that grants nothing.
- Test and live environments share endpoints: production refuses test traffic.

### Secrets and personal data

- A secret lives only as long as it is needed; one that passes through the database is cleared in
  the same statement that marks it used.
- Logs and error messages never carry the payload. Log an identifier, not the body.
- Nothing sensitive is returned for convenience.
- Data kept indefinitely is a liability: anything holding identity documents or personal data gets
  a retention limit and a job that enforces it, in the same change that creates it.

### In practice

- Security-relevant code ships with tests that exercise the control being **defeated**: the wrong
  signature, the expired session, the second settler, the missing secret.
- Before calling a security-relevant change finished, review it against this section and the ASVS
  chapters above, and write down what was found, including nothing.
- When a control is deliberately absent or weakened, say so in the pull request and in a code
  comment, with the reason.

## Code quality: Twelve-Factor App and Google Engineering Practices

- **The Twelve-Factor App** (https://12factor.net) governs configuration, deployment and scaling.
- **Google Engineering Practices** (https://github.com/google/eng-practices) govern readable,
  reviewable code and code review.

### Twelve-Factor, as applied here

1. **Codebase**: one repository; every environment deploys from it.
2. **Dependencies**: declared in `package.json`; nothing assumed installed globally.
3. **Config**: in environment variables or a secret manager, never in code.
4. **Backing services** (Neon, R2, the messaging and payment providers) are attached resources,
   reachable only through configuration.
5. **Build, release, run** are separate: `npm run build` and the container image, then
   configuration per environment, then run.
6. **Processes** are stateless; anything that persists goes to Postgres or R2.
7. **Port binding**: the API binds the port it is given (`PORT`).
8. **Concurrency**: scale out with more stateless instances.
9. **Disposability**: fast start-up, graceful shutdown on SIGTERM (`server/src/lib/shutdown.ts`).
10. **Dev/prod parity**: Neon branches keep development and test close to production.
11. **Logs** are an event stream to stdout, never files managed by the app.
12. **Admin processes** (migrations, scheduled jobs) run as one-off processes from the same image.

### Engineering practices

- Small, focused changes: one logical change per commit and per pull request.
- Every commit message says what changed and why.
- Code is written for the reader: clarity over cleverness.
- Style is enforced by the linter (`oxlint`), so review focuses on correctness and design.
- Behaviour changes come with tests.

## Testing: everything is testable

Unit and integration tests are mandatory for new logic. References:
[Software Engineering at Google](https://abseil.io/resources/swe-book) for test sizes, and the
[Testing Library guiding principles](https://testing-library.com/docs/guiding-principles/) for
component tests.

- **Unit tests**: pure functions, hooks, isolated logic. Runner: Vitest.
- **Component tests**: rendered and driven through React Testing Library, asserting on what a user
  sees and does, never on implementation details.
- **Integration tests**: across a real boundary, such as a route against a real Postgres (a local
  container in CI, a disposable Neon branch otherwise) inside a transaction rolled back after
  each test. Not mocked into meaninglessness.
- **End-to-end tests**: for critical flows when they are worth it (e.g. Playwright). The app must
  not be built in a way that blocks adding them.

In practice:

- No function, hook, component or query ships without at least one test, except pure markup or
  styling.
- Design for testability: pure functions for business logic, injected dependencies (database,
  storage, providers) so tests substitute fakes.
- Tests land in the same pull request as the behaviour they cover.
- CI runs on every push and pull request; a red test blocks the merge like a failed build.

## Code review

Every change is reviewed line by line before it is merged, whoever or whatever wrote it:

- Don't accept a diff you have not read and understood in full, however small.
- Pay particular attention to authentication, authorisation, database queries, secrets and
  configuration, and dependencies.
- If something isn't understood, get it explained before merging. Never merge code you can't
  explain.
- Whoever merges a change is accountable for it.

## Git workflow

Every change to `main` goes through a feature branch (`feat/…`, `fix/…`, `docs/…`) and a pull
request, gated on green CI (lint, build, tests). Work is committed in small, focused pieces, the
branch is pushed, and a pull request is opened. Nothing is pushed directly to `main`.

Branch protection on `main` (require a pull request and the CI checks, including for
administrators) should be turned on as soon as the GitHub plan allows it, to make this a technical
rule rather than a convention.

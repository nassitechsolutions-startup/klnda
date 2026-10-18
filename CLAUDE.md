# klnda

> **About this file**: this document is for developers working on this project with an AI
> coding assistant's help. It is loaded automatically by the AI assistant at the start of every
> session on this repo and sets the rules it must follow — project stack, mandatory security
> baseline, coding language, and expected behavior when in doubt. This is not end-user
> documentation or an installation guide.

## Stack


- **Frontend**: React + TypeScript + Vite
- **Styling**: Tailwind CSS (v4, via `@tailwindcss/vite`) — the default for UI work on this
  project; don't introduce a second styling approach (CSS-in-JS, another CSS framework) without
  asking first.
- **Component pattern**: shadcn/ui's approach for interactive primitives (Button, Input, and
  later Dialog/Select/Tabs/Tooltip/etc.) — component source lives in `src/components/ui/`,
  copied in and fully owned (not an installed styled-component-library dependency), built on
  Radix UI primitives for accessibility/keyboard/focus behavior, restyled with klnda's own
  tokens from `src/styles/theme.css` rather than shadcn's default palette. A prebuilt styled
  library (MUI, Chakra, Ant Design, Mantine) was considered and rejected: they ship their own
  strong visual identity that would fight the bespoke klnda design system rather than reuse it.
  `components.json` + the `@/*` path alias are configured so `npx shadcn add <component>` works
  for pulling in new primitives.
- **Backend / Auth**: custom Node backend, auth implemented from scratch against Neon (email/password,
  Google OAuth, phone OTP over WhatsApp with SMS fallback, hashed codes, sessions, admin
  temporary-password flow) — per `docs/klnda-spec.md` §6. Firebase Auth was
  evaluated and rejected: its built-in flows don't cover custom WhatsApp/SMS OTP, hashed codes,
  or admin-issued temporary passwords, so building auth ourselves on Neon was the closer fit and
  keeps everything reviewable under the ASVS L3 bar below. Object storage for KYC documents
  (RCCM/NIU uploads) is still an open choice — decide it before the KYC/onboarding phase.
- **Notifications**: SMS via MboaSMS, WhatsApp and transactional e-mail via Zindua — both paid
  accounts, both reached through the clients in `server/src/lib/providers/`, whose README records
  the two places the providers force a departure from `docs/klnda-spec.md` §15. Routing is
  WhatsApp-first with an automatic SMS fallback, selectable by config (`OTP_PRIMARY_CHANNEL`).
  Meta's WhatsApp Business API is not used directly: Zindua fronts it, which removes the template
  approval step from our critical path.
- **Database**: Neon (Postgres 18, AWS `eu-central-1`)
- **Product spec**: `docs/klnda-spec.md` is the normative source for business logic, DB schema,
  and copy — when it conflicts with a mockup, the spec wins; where the spec is silent, the
  mockup (design-project export files) is authoritative.
- **i18n**: French is the default locale, English is fully supported (`users.locale`); this
  supersedes the general "default UI copy is English" fallback below — UI copy for this product
  ships in both languages from the start.

## Language: English only in code

All code must be written in English — variable/function/class names, comments, docstrings,
commit messages, log messages, error messages returned by the code, and code-level documentation
(READMEs under `src/`, JSDoc, etc.). This applies regardless of the language used in conversation
with the user. User-facing UI text is the only exception, and only once the project defines an
i18n/localization strategy — until then, default UI copy is also English.

## Security baseline: OWASP ASVS Level 3 — mandatory, project-wide

Every piece of code written in this project — frontend, Firebase config/rules, any backend/API
layer, and the Neon/Postgres access layer — must be designed and reviewed against the **OWASP
Application Security Verification Standard (ASVS) v5.0.0, Level 3** (the highest assurance
level). This applies for the entire lifetime of the project, not just at launch.

Reference: https://github.com/OWASP/ASVS (v5.0.0)

### How the AI assistant must apply this

- Before implementing anything security-relevant (auth, session/token handling, access control,
  input validation/encoding, secrets, cryptography, API design, error handling, logging, file
  handling, Firebase Security Rules, Neon/Postgres access), check it against the relevant ASVS
  L3 requirements for that area.
- **When in doubt, ask the user first.** Any time a security decision is ambiguous, involves a
  real trade-off (UX vs. security, cost vs. security, complexity vs. security), or ASVS L3 calls
  for something that needs an org-level process rather than code (e.g. independent audits,
  penetration testing, HSM-backed key management) — stop and ask rather than guessing or
  silently downgrading the requirement.
- Never weaken or skip a security control to make something "work faster" without flagging it
  to the user first.
- Secrets (Firebase config/service-account keys, Neon connection strings, API keys) must never
  be committed to the repo. Use environment variables / a secret manager; `.env*` files stay
  gitignored.

### Priority ASVS chapters for this stack

- **V1 — Encoding & Sanitization**: validate all input, encode all output. React/JSX escapes by
  default — treat `dangerouslySetInnerHTML`, dynamic URLs, and any SQL sent to Neon as
  high-risk points.
- **V2 — Validation & Business Logic**: enforce validation server-side; never trust client-only
  checks, even for L1-looking rules.
- **V3 — Web Frontend Security**: CSP, secure headers, clickjacking protection, no sensitive
  data (tokens, PII) in `localStorage`/`sessionStorage` without a documented reason.
- **V4 — API & Web Service**: every Firebase callable function / REST endpoint in front of
  Neon must authenticate and authorize the call server-side — never rely on the frontend
  hiding a button.
- **V6 — Authentication**: use Firebase Auth correctly (MFA where relevant at L3, secure
  session/password policies); no home-grown auth logic.
- **V7 — Session Management**: correct expiry/rotation and secure handling of Firebase ID
  tokens.
- **V8 — Authorization**: enforce access control server-side via Firebase Security Rules and
  Neon-side checks (row-level / query-scoped), in addition to any UI-level restriction.
- **V9 — Self-contained Tokens**: correct verification of JWTs / Firebase ID tokens on every
  server-side call that receives one.
- **V11 — Cryptography**: only vetted libraries and Firebase/Neon-native mechanisms; no
  custom crypto; correct key management and rotation.
- **V13 — Configuration**: least-privilege Firebase Security Rules, least-privilege Neon roles,
  no debug/test endpoints reachable in production.
- **V14 — Data Protection**: PII minimization, encryption in transit (TLS everywhere) and at
  rest, no sensitive data in logs or error messages.

This document sets the code-level target. Some ASVS L3 requirements are organizational (audits,
formal pen tests) rather than something a single code change can satisfy — those get flagged to
the user rather than silently marked done.

## Security is the priority, not a later pass

The ASVS L3 baseline above says *which standard* applies. This section says *how to work*, and it
outranks velocity, scope and elegance. When a security control and a deadline, a simpler design, or
a nicer flow are in conflict, the control wins — or the conflict gets raised with the user. It is
never resolved silently in favour of shipping.

**Think about the attack while writing the feature, not afterwards.** For every piece of code that
touches data or money, answer these before it is written, not after:

- Who is allowed to do this, and where is that enforced *server-side*?
- What does an attacker who already has a valid session, or a stolen one, get out of this?
- What happens if this is called a thousand times a second, out of order, or twice at once?
- What does the failure path grant? A control that fails open is not a control.

### Rules that came from real defects in this codebase

These are not hypotheticals. Each one was found here, after the code looked finished and reviewed.
Treat them as a checklist with teeth.

- **A schema table is not an implementation.** `auth_throttle` existed in the schema for months
  while nothing used it, so there was no brute-force protection at all on the password login. If
  the spec or the schema implies a control, grep for its *use* before believing it exists.
- **A global rate limit is not an authentication control.** 300 requests a minute is a ceiling
  against pool exhaustion; it still allows 18,000 password guesses an hour against one account.
  Authentication needs its own per-identity throttle with a lockout.
- **Client-side expiry is not expiry.** A cookie `maxAge` is an instruction to a browser. If the
  server does not check an absolute and an idle deadline on every lookup, an exfiltrated session
  token is valid forever. Expiry belongs in the query, not in the cookie.
- **Changing a password must end every other session.** Otherwise the attacker who caused the
  change keeps their access. Apply it to *every* credential change, not just the reset flow.
- **Equal answers are not enough; equal timing matters too.** Returning the same generic error for
  an unknown account and a wrong password still leaks the account's existence if one path skips the
  hash comparison. Do the work either way.
- **A plugin that is registered is not a plugin that runs.** `@fastify/rate-limit` attaches
  per-route; every route had been registered before it loaded, so the configuration read correctly
  and applied to nothing. Assert the effect — a header, a 429 — never the configuration.
- **Library defaults are written for someone else's application.** Helmet's default CSP re-added
  `script-src 'self'` and `style-src 'unsafe-inline'` on top of `default-src 'none'`. Read what a
  default expands to before trusting it.
- **A status is not an entitlement.** Paid access was read from `subscription_status != 'COUPE'`,
  but a status only moves when a scheduled job runs. An expired trial, a subscription cancelled
  months ago and a renewal that simply lapsed all kept full access, write access and search
  prominence until a cron happened to notice — and indefinitely if it never ran. Derive an
  entitlement from the dates that bound it; let the jobs make the *status* true, and never grant
  anything because a job updated a column.
- **A counter is not a deadline.** The only road to "unpaid" was two failed debits, which requires
  the customer to *try* to pay. Anyone who simply stopped paying was never asked again. If a state
  is supposed to be reached by the passage of time, something has to watch the clock.
- **A rule expressed twice drifts.** The same access rule lives in TypeScript and in the search
  SQL, because filtering in the query is what stops a hidden row leaking through pagination. Two
  copies is sometimes the right call — but then a test has to drive every case through both and
  fail when they disagree, or the two will quietly answer differently.
- **Not every failure is the failure you are counting.** A dunning counter meant "the debit was
  refused" was also being incremented for a push the customer never opened, bringing forward a
  penalty on evidence that did not exist. Check that what you increment is what the rule is about.

### Money and provider callbacks

Anything that moves money, or that decides someone has paid, follows these without exception:

- **Never record a payment as settled on anything but the provider's own confirmation.** No
  optimistic activation, no "it will almost certainly succeed", no synchronous stub that pretends.
  A stub that grants paid access is a production incident waiting for a deploy, not a placeholder.
- **A deployment without payment credentials refuses to take payments** (503), and never falls
  back to granting the thing that was supposed to be paid for.
- **Webhooks authenticate by signature over the exact bytes received**, compared in constant time,
  and fail closed — including when the secret is unconfigured. An unconfigured secret must never
  mean an open endpoint.
- **Idempotency is enforced in the database**, by a unique key or a conditional `UPDATE ... WHERE
  status = ...`, never by reading first and writing after. Every provider redelivers, and two
  settlers will race.
- **An unrecognised provider status is treated as the state that grants nothing.** Guessing "paid"
  on a status nobody understood hands out the product.
- **Test and live environments share endpoints.** If a provider flags test traffic, production must
  refuse it: a simulated payment must not credit a real account.

### Secrets and personal data

- **A secret lives only as long as it is needed.** A credential that has to pass through the
  database to be delivered is cleared once it has been — in the same statement that marks it sent,
  so a crash cannot leave it behind.
- **Logs and error messages never carry the payload.** Provider responses contain phone numbers;
  exception messages reach the logs. Log an identifier, not the body.
- **Nothing sensitive is returned "for convenience".** A working credential in an HTTP response is
  in the browser's network log and in every proxy on the way.
- **Data kept indefinitely is a liability.** Anything holding identity documents or personal data
  gets a retention limit and a job that enforces it, in the same change that creates it.

### How the AI assistant must apply this

- Security-relevant code ships with tests that exercise the control being *defeated*, not only the
  happy path: the wrong signature, the expired session, the second settler, the missing secret.
  A control with no failing-case test is an untested control.
- Before reporting a security-relevant task finished, audit what was written against this section
  and the ASVS chapters above, and report what was found — including nothing.
- When a control is deliberately absent or weakened, say so explicitly in the response and in the
  code comment, with the reason. Silence reads as "handled".
- Ask the user rather than guessing whenever a trade-off is real. "When in doubt, ask" from the
  Security baseline above applies with full force here.

## Code quality & scalability baseline: Twelve-Factor App + Google Engineering Practices

Beyond the ASVS security bar above, the codebase and architecture must follow two internationally
recognized references:

- **The Twelve-Factor App** — https://12factor.net — methodology for building scalable,
  portable, maintainable applications. Governs how the app is configured, deployed, and scaled.
- **Google Engineering Practices** — https://github.com/google/eng-practices — standards for
  writing readable, reviewable, maintainable code and for doing code review well.

### Twelve-Factor App — key rules for this stack

1. **Codebase**: one codebase in this git repo, tracked in version control; multiple deploys
   (dev/staging/prod) come from the same codebase via Firebase projects and Neon branches, not
   forks or copies.
2. **Dependencies**: declare all dependencies explicitly in `package.json`; never assume a
   globally installed package.
3. **Config**: Firebase config and Neon connection strings live in environment variables, never
   hardcoded or committed (see the Security baseline above).
4. **Backing services**: treat Firebase and Neon as attached, swappable resources — reachable
   only via config, so an environment can be repointed without a code change.
5. **Build, release, run**: keep build (`vite build`), release (build + config for an
   environment), and run strictly separate stages.
6. **Processes**: app processes are stateless; anything that must persist goes in Neon/Firebase,
   never in memory or on local disk.
7. **Port binding**: any backend service (e.g. Cloud Functions, a future API layer) is
   self-contained and exposes itself via port binding rather than relying on an external
   runtime injecting it into a container.
8. **Concurrency**: scale out via stateless horizontal scaling rather than growing a single
   process.
9. **Disposability**: fast startup and graceful shutdown; processes are safe to kill/restart
   at any time.
10. **Dev/prod parity**: keep dev, staging, and prod as close as possible (use Neon branching to
    mirror prod data/schema in dev/preview environments).
11. **Logs**: treat logs as event streams written to stdout/stderr or a logging service
    (Firebase/Neon/Cloud logging), never managed as local log files by the app itself.
12. **Admin processes**: one-off admin/maintenance tasks (migrations, backfills) run as one-off
    processes in the same environment and codebase as the app, not as ad hoc scripts elsewhere.

### Google Engineering Practices — key rules

- Keep changes small, focused, and independently reviewable — one logical change per commit/PR
  (this is why work here is committed in separate, purpose-scoped pieces).
- Every change has a clear, single purpose reflected in its commit message: what changed and why.
- Write code for the reader, not just for it to work — favor clarity over cleverness, even if
  more verbose.
- Enforce consistent style through the linter (`oxlint`, already configured) rather than manual
  nitpicking, so review focuses on correctness and design.
- Behavior changes come with tests where feasible, so regressions are caught automatically, not
  by re-reading the diff later.

### How the AI assistant must apply this

- Default new code and architecture decisions to these two references, the same way the
  Security baseline is the default for anything security-relevant.
- Prefer many small, focused commits over one large one (already the working pattern in this
  project).
- If a scalability/architecture decision has a real trade-off (e.g. cost vs. horizontal
  scalability, simplicity vs. Twelve-Factor purity), ask the user rather than picking silently.

## Testing baseline: everything must be testable

All code in this project must be written to be testable, and **unit and integration tests are
mandatory for any new logic, not optional**. This follows two references, chosen for consistency
with the baselines above:

- **Software Engineering at Google — testing chapters** — free online at
  https://abseil.io/resources/swe-book — source of the "test sizes" model (small/unit,
  medium/integration, large/e2e) used below. Consistent with the Google Engineering Practices
  already adopted.
- **Testing Library Guiding Principles** — https://testing-library.com/docs/guiding-principles/
  — "The more your tests resemble the way your software is used, the more confidence they can
  give you." Governs how React components are tested (behavior, not implementation details).
- **Firebase Local Emulator Suite** — https://firebase.google.com/docs/emulator-suite — required
  for any test that touches Auth/Firestore/Functions, so tests never run against real Firebase
  projects or production data.

### Test types required in this project

- **Unit tests (small)** — pure functions, hooks, isolated logic. Runner: Vitest.
- **Component tests** — React components rendered and interacted with via React Testing Library,
  asserting on what a user would see/do, never on internal implementation details.
- **Integration tests (medium)** — behavior across a real boundary: a component wired to Firebase
  Auth/Firestore via the Local Emulator Suite, or a data-access function against Neon (a
  disposable test database or a throwaway Neon branch) — not mocked into meaninglessness.
- **End-to-end tests (large)** — reserved for critical user flows once there's enough surface to
  justify them (e.g. Playwright). Not required from day one, but the app must be built so adding
  them later isn't blocked.

### How the AI assistant must apply this

- No new function, hook, component, Firebase Security Rule, or Neon query ships without at least
  one test exercising it — the only exception is pure markup/styling with no logic.
- Favor testable design by default: pure functions for business logic, dependency injection for
  Firebase/Neon clients, so tests can substitute fakes/emulators instead of hitting real services.
- Tests for new behavior land in the same commit/PR as that behavior, never as a "follow-up".
- Tests run in CI (see the `CI` workflow) on every push and PR to `main`; a red test blocks merge
  the same way a failed build does.

## Mandatory human review of AI-generated code

Any developer who uses an AI assistant to produce code, config, or
infrastructure changes for this project **must review that output line by line** before
committing or merging it. AI assistance does not replace a developer's understanding and
responsibility for the code they submit:

- Do not accept a diff you have not read and understood in full, no matter how small it looks.
- Pay particular attention to anything touching authentication, authorization, Firebase Security
  Rules, Neon/Postgres queries, secrets/config, and dependencies — this is exactly where an
  unreviewed AI mistake becomes a security incident under the ASVS L3 bar set above.
- If something in the AI's output isn't understood, ask the AI to explain it before merging —
  never merge code you can't explain yourself.
- The developer who commits AI-assisted code remains accountable for it, the same as for any
  other code they write.

## Git workflow: `main` goes through PRs, by discipline

Every change to `main` goes through a feature branch + pull request, gated on green CI
(lint + build + test). No separate approval is required (the project is currently solo).

Note: this is currently **enforced by discipline, not by GitHub**. `klnda` is a private repo
on an organization's Free plan, and GitHub only offers branch protection rules on private repos
starting at the Team plan — attempting to enable it returns a 404. If the org upgrades to Team
(or the repo ever needs to go public), turn on branch protection on `main` (require PR, require
the `Lint, build, test` status check, `enforce_admins: true`) to make this a hard technical
block instead of a followed convention.

- The AI assistant works on a feature branch (e.g. `feat/...`, `fix/...`, `docs/...`), commits
  there in small, focused pieces per the Google Engineering Practices baseline above, then pushes
  the branch and opens a PR — it does not push directly to `main`, even though nothing currently
  blocks that technically.
- The PR merges once CI is green; the user decides whether they merge it themselves or ask the
  AI assistant to.
- Commits carry no AI attribution — no `Co-Authored-By` trailer, no mention of the AI tool by
  name in the message. This is a standing preference, not a per-project choice.

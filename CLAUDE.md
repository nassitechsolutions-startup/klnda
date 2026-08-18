# klnda

> **About this file**: this document is for developers working on this project with Claude's
> help (Claude Code / AI assistance). It is loaded automatically by Claude at the start of every
> session on this repo and sets the rules the AI must follow — project stack, mandatory security
> baseline, coding language, and expected behavior when in doubt. This is not end-user
> documentation or an installation guide.

## Stack

- **Frontend**: React + TypeScript + Vite
- **Backend / Auth**: Firebase (Authentication, and likely Functions/Hosting as the project grows)
- **Database**: Neon (Postgres 18, AWS `eu-central-1`)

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

### How Claude must apply this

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

## Mandatory human review of AI-generated code

Any developer who uses Claude (or any other AI assistant) to produce code, config, or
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

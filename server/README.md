# klnda server

Fastify API + Neon/Postgres schema, migrations, and dev seed data (`docs/klnda-spec.md` §5, §6, §16).

## Setup

```bash
cd server
npm install
cp .env.example .env   # fill in DATABASE_URL, CORS_ORIGIN, and a generated COOKIE_SECRET
```

Generate `COOKIE_SECRET` with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

## Migrations

Plain numbered `.sql` files in `migrations/`, applied once each and tracked in a
`schema_migrations` table by `scripts/migrate.ts`. No down-migrations: this is a brand-new
schema with no production data yet, so a rollback is a hand-written SQL statement run once, not
a generalized feature worth maintaining.

```bash
npm run migrate
```

Adding a table or column: add the next-numbered `.sql` file to `migrations/`, run `npm run
migrate` again — already-applied files are skipped.

## Seed

```bash
npm run seed
```

Dev-only data: 7 business categories, `platform_settings`, and one demo business ("Salon Éclat",
matching `src/features/booking/data.ts`'s mock catalog) with an owner, a client, services, hours,
and a trial subscription. Safe to re-run — every insert is idempotent. Never run against
anything resembling production data; the script prints the demo login credentials it creates.

## Running the API

```bash
npm run dev     # watches src/, listens on PORT (default 8787)
```

`GET /health` is a plain liveness check. Auth routes live under `/api/auth/*` (see
`src/routes/auth.ts`): `signup`, `login`, `complete-profile`, `phone/send-code`,
`phone/verify-code`, `logout` — the same slice of `docs/klnda-spec.md` §6 that
`src/features/auth/AuthPage.tsx` covers on the frontend (login, signup, the mandatory phone
step, OTP). Forgot-password, the admin forced-password-change endpoint, and Google OAuth aren't
built yet — separate follow-ups, matching how the frontend shipped them as separate PRs.

Errors are returned as `{ error: { code, field? } }` with stable machine-readable codes (see
`src/lib/errors.ts`), never localized messages — the frontend already owns every string a user
sees (`src/i18n/locales/{fr,en}.json`) and maps codes to them itself.

There's no real WhatsApp/SMS provider wired up yet (Meta WhatsApp Business template approval and
an SMS gateway are both external, unstarted dependencies — see the project roadmap). Locally,
`ConsoleOtpProvider` logs the OTP code instead of delivering it, and `phone/send-code` echoes it
back as `devCode` in the response — **only** outside production (`server.ts` refuses to start
with this provider when `NODE_ENV=production`). Swap in a real provider by implementing
`OtpProvider` (`src/lib/otp.ts`) and passing it to `buildApp` instead.

## Tests

```bash
npm run test        # unit tests + integration tests against the real Neon database
npm run test:watch
```

Integration tests (`test/routes/`) run against the actual Neon database configured in `.env`,
each wrapped in a transaction that's rolled back afterward (`test/helpers/testDb.ts`) — real
Postgres behavior (unique/exclusion constraints, citext, …), no rows left behind. Not wired into
CI yet: that needs a `DATABASE_URL` GitHub Actions secret, ideally pointing at a dedicated Neon
test branch rather than the shared dev branch — a deliberate follow-up, not an oversight.

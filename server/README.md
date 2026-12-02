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
`phone/verify-code`, `forgot-password`, `reset-password`, `change-password`, `logout` — the slice
of `docs/klnda-spec.md` §6 that `src/features/auth/AuthPage.tsx` covers on the frontend. Google
OAuth isn't built yet, a separate follow-up matching how the frontend shipped each screen as its
own PR.

Errors are returned as `{ error: { code, field? } }` with stable machine-readable codes (see
`src/lib/errors.ts`), never localized messages — the frontend already owns every string a user
sees (`src/i18n/locales/{fr,en}.json`) and maps codes to them itself.

## Production image

Production runs compiled JavaScript from the image in `Dockerfile`, never `tsx`:

```bash
npm run build                         # tsc -p tsconfig.build.json -> dist/
docker build --tag klnda-server .     # the API and the one-off processes, one image
```

The same image runs the API (its default command) and, with a different command, the migrations
and the four scheduled processes (jobs, worker, reconcile, calendar); the list is at the top of the
`Dockerfile`. Each process is given only the settings it reads: `COOKIE_SECRET` goes to the API alone. Configuration comes
only from the environment. The `Server image` CI job builds it on every pull request, applies the
migrations from it, checks `/health`, and checks that SIGTERM drains and exits 0.

### Database roles

Production uses two roles. The **owner** that Neon creates runs the migrations, and nothing else. The
**API** runs as `klnda_app`, which can read and write rows and draw from the sequences, and is
refused CREATE, ALTER, DROP, TRUNCATE, temporary tables, any write to `schema_migrations`, and any
update or deletion in the audit trails (`moderation_log`, `platform_settings_history`,
`appointment_events`), which it can only add to (`src/lib/appRole.ts`, ASVS V13).

```bash
# Once per database, with the OWNER's connection string in DATABASE_URL. Writes the API's
# DATABASE_URL line to the file (readable by its owner only) and prints nothing secret.
node scripts/appRole.js klnda_app ./klnda_app.env
# Every migration run afterwards re-grants, which covers the tables a migration adds:
APP_DB_ROLE=klnda_app node scripts/migrate.js
```

The API's `DATABASE_URL` is the line from that file; delete the file once it is in the platform's
secret settings. Running the script again rotates the password, so do it just before redeploying.
The `Server image` CI job runs the API as this role and checks that it reads and writes rows.

Two variables matter as soon as there is a proxy in front, and production refuses to start
without the first:

- `TRUSTED_PROXY_HOPS`: how many reverse proxies append to `X-Forwarded-For`. 1 behind Cloud Run
  alone, 2 behind Cloudflare and Cloud Run. Every rate limit and login throttle is keyed on the
  address this decides (`src/lib/proxyTrust.ts`).
- `ORIGIN_AUTH_SECRET`: the secret Cloudflare adds in the `x-klnda-origin-auth` header. Required
  above one hop, because the platform's own URL otherwise bypasses Cloudflare.

## File storage

Logos, banners and KYC documents go to Cloudflare R2 when the `R2_*` variables are set, and are
inlined as data URLs when they are not (local development only; production refuses to start
without R2). Two buckets, because R2 makes a bucket public as a whole:

- **public** (`R2_PUBLIC_BUCKET`): logos and banners, served from `R2_PUBLIC_BASE_URL`. Each
  upload gets a new random key, so the images are cached for a year without ever going stale, and
  a replaced image is deleted (`src/lib/imageStore.ts`).
- **private** (`R2_KYC_BUCKET`): the RCCM and NIU. The database keeps an `object:<key>`
  reference, and the API hands the owner or a reviewing admin a signed URL valid for 5 minutes on
  each request (`src/lib/kycDocuments.ts`). Documents stored as data URLs before R2 keep working.

A submission whose upload fails part-way deletes what it had already stored, so no identity
document is left in the bucket without a row pointing at it.

KYC documents are kept for **one year** after they stop being needed: a dossier rejected and never
sent again, a document replaced by a newer one, a closed business (`KYC_RETENTION_DAYS` in
`src/lib/jobs/schedule.ts`). `npm run jobs` enforces it, and also deletes any stored file no row
points at once it is a day old. That makes the jobs process the one scheduled process that needs the
`R2_*` settings; the worker and the reconciliation do not.

## Outbound messaging

SMS goes out through MboaSMS, WhatsApp and transactional e-mail through Zindua. The clients, the
WhatsApp-first routing with its automatic SMS fallback, and two documented departures from
`docs/klnda-spec.md` §15 are described in `src/lib/providers/README.md`. Configuration keys are
in `.env.example`.

Locally, leave the API keys unset: `ConsoleOtpProvider` then logs the OTP code instead of
delivering it, `ConsoleEmailProvider` logs the reset link, and `phone/send-code` and
`forgot-password` echo them back as `devCode` and `devResetUrl` in the response. That happens
**only** outside production. With `NODE_ENV=production`, `server.ts` refuses to start unless
`ZINDUA_API_KEY` and `MBOASMS_API_KEY` are both set, rather than silently downgrading to a
provider that delivers nothing.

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

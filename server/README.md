# klnda server

Neon/Postgres schema, migrations, and dev seed data (`docs/klnda-spec.md` §5). No HTTP API yet —
that starts in the next phase (auth).

## Setup

```bash
cd server
npm install
cp .env.example .env   # fill in DATABASE_URL with your Neon connection string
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

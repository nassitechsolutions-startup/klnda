# klnda

**One link shows real availability, takes the request and sends the reminders.**

klnda is an appointment-booking marketplace for beauty, wellness and personal-care businesses in
Cameroon. Clients search a business, see slots that are actually free, and send a booking
request — free, no payment online. Businesses pay a subscription (Mobile Money) to manage their
services, hours and requests, and get discovered on the marketplace.

![klnda landing page](docs/screenshots/landing-hero.png)

## What is in the repository

- **The web app** (`src/`): the public site and search, business pages and booking, the client
  space, the business space (agenda, requests, services, hours, profile, verification,
  subscription), the onboarding of a new business, and the admin back office.
- **The API** (`server/`): a Fastify API on Postgres (Neon), with authentication, bookings,
  availability, KYC review, subscriptions and Mobile Money payments, notifications, and the
  scheduled jobs. See [server/README.md](server/README.md).
- **The specification** (`docs/klnda-spec.md`): business rules, database schema, state machines and
  the notification matrix. It is normative: where a mockup and the spec disagree, the spec wins.

## Stack

- **Frontend**: React 19 + TypeScript, Vite, Tailwind CSS v4 (`src/styles/theme.css` holds the
  klnda design system, light and dark), React Router, i18next (French default, English complete).
- **Backend**: Node + Fastify, Postgres 18 on Neon, Cloudflare R2 for files.
- **Providers**: Zindua (WhatsApp, e-mail), MboaSMS (SMS), SasPay (Mobile Money).
- **Testing**: Vitest and React Testing Library; the API tests run against a real Postgres.

The reasoning behind each choice, and the rules every change follows, are in
[CONTRIBUTING.md](CONTRIBUTING.md).

## Getting started

Frontend:

```bash
npm install
npm run dev       # http://localhost:5173
```

```bash
npm run build          # typecheck + production build
npm run test           # run the test suite once
npm run test:watch     # watch mode
npm run test:coverage  # with coverage
npm run lint           # oxlint
```

API: see [server/README.md](server/README.md) for its configuration (`server/.env.example`),
migrations, seed data, tests and production image.

## Project structure

```text
src/
  components/   shared UI (header, footer, icons, inputs) and ui/ primitives
  features/     one folder per area: landing, search, businesses, booking, auth, client,
                onboarding, pro, admin, staticPages, system
  hooks/        shared React hooks
  i18n/         locale files (fr.json, en.json) and setup
  lib/          API client and shared helpers
  providers/    theme and app-wide providers
  styles/       theme.css (design tokens), base styles, animations
server/
  src/          the API: routes, domain logic, provider clients, scheduled jobs
  migrations/   numbered SQL migrations
  scripts/      one-off processes: migrate, jobs, worker, reconcile
  test/         unit and integration tests
docs/
  klnda-spec.md        the product and backend specification
  zindua-templates.md  the WhatsApp and e-mail templates as configured at Zindua
```

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) before making a change. In short:

- Every change goes through a feature branch and a pull request, gated on CI (lint, build, tests).
- New logic ships with tests in the same pull request.
- Security-relevant code is held to OWASP ASVS Level 3.
- Every change is reviewed line by line before it is merged.

## License

Private, proprietary — © klnda. Not licensed for reuse or redistribution.

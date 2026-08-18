# klnda

**One link shows real availability, takes the request and sends the reminders.**

klnda is an appointment-booking marketplace for beauty, wellness and personal-care businesses in
Cameroon. Clients search a business, see slots that are actually free, and send a booking
request — free, no payment online. Businesses pay a subscription (Mobile Money) to manage their
services, hours and requests, and get discovered on the marketplace.

![klnda landing page](docs/screenshots/landing-hero.png)

## Status

Frontend in active development, built screen by screen against the imported design project.
Done so far: design tokens, the marketing landing page. See [CLAUDE.md](CLAUDE.md) for the full
roadmap and the rules this repo is built under.

## Stack

- **Frontend** — React 19 + TypeScript, Vite
- **Styling** — Tailwind CSS v4 (`src/styles/theme.css` — the klnda design system ported to a
  Tailwind theme, light + dark)
- **i18n** — i18next / react-i18next, French default, English complete
- **Routing** — React Router
- **Testing** — Vitest + React Testing Library
- **Backend** (in progress) — a custom Node API against Neon (Postgres); see
  [CLAUDE.md](CLAUDE.md) for why this isn't Firebase Auth

## Getting started

```bash
npm install
npm run dev       # http://localhost:5173
```

Other scripts:

```bash
npm run build          # typecheck + production build
npm run test            # run the test suite once
npm run test:watch      # watch mode
npm run test:coverage   # with coverage
npm run lint             # oxlint
```

## Project structure

```
src/
  components/       shared UI primitives (Icon, Logo)
  features/landing/ the marketing landing page — components, seed data, per-item colors
  hooks/            useTheme, useReveal (scroll animations), useTilt, useCountUp
  i18n/             locale files (fr.json, en.json) and setup
  providers/        ThemeProvider (light/dark, persisted)
  styles/           theme.css (design tokens), base.css, animations.css
docs/
  klnda-spec.md      the product/backend specification — normative for business logic and schema
  screenshots/        images used in this README
```

## Design source

The UI is built against a design project — design tokens, a component library, and 15
high-fidelity mockups covering every screen. `docs/klnda-spec.md` is the accompanying technical
specification: database schema, business logic, state machines, and the notification matrix.
Where a mockup and the spec disagree, the spec wins.

## Contributing

This repo follows the rules in [CLAUDE.md](CLAUDE.md) — read it before making changes. In short:

- Every change goes through a feature branch + pull request, gated on CI (lint, build, test).
- New logic ships with tests in the same PR, not as a follow-up.
- Security-relevant code is held to OWASP ASVS Level 3.
- Review any AI-assisted change line by line before merging — you stay accountable for it.

## License

Private, proprietary — © NassiTech Solutions. Not licensed for reuse or redistribution.

# SkyOps

A working mini airline platform. Passengers book flights, crew are rostered within duty and rest limits,
an operations control centre watches the network live, and when a disruption hits, SkyOps proposes a
full recovery plan (crew swaps, passenger rebooking, gate changes) that a controller approves in one click.

SkyOps Air is a fictional airline based in Lagos (LOS), with a schedule modelled on real Nigerian routes.

> **Status:** Phase 1 (schedule and reservations) in progress. The crew legality engine already works:
> see `packages/legality` and `POST /api/v1/legality/check`.

## Stack

| Layer     | Choice                                                             | Hosting (free)    |
| --------- | ------------------------------------------------------------------ | ----------------- |
| Web       | Next.js 16 (App Router), React 19, Tailwind 4, MapLibre (Phase 3)  | Vercel            |
| API       | NestJS 12 modular monolith, Socket.IO (Phase 3), pg-boss (Phase 3) | Render            |
| Database  | PostgreSQL via Prisma 7                                            | Neon              |
| Live data | OpenSky Network API                                                | —                 |
| Monorepo  | pnpm workspaces + Turborepo                                        | GitHub Actions CI |

## Repo layout

```
apps/
  web/          Next.js: (passenger) (agent) (crew) (ops) (admin)
  api/          NestJS: schedule, reservations, crew, ops, disruption, platform
    prisma/     schema, migrations, seed
packages/
  domain/       shared enums, status machines, Zod schemas, simulation clock
  legality/     pure TypeScript crew legality engine + tests
  ui/           design tokens
docs/adr/       architecture decision records
```

## Run it locally

Prerequisites: Node 22, pnpm (`corepack enable`), a free [Neon](https://neon.com) database.

```bash
pnpm install
cp .env.example apps/api/.env              # fill in DATABASE_URL and DIRECT_URL from Neon
cp apps/web/.env.example apps/web/.env.local
pnpm db:migrate                            # creates the tables
pnpm db:seed                               # airports, fleet, routes
pnpm dev                                   # web: http://localhost:3000  api: http://localhost:3001/docs
```

Useful checks:

```bash
pnpm typecheck && pnpm test && pnpm build
pnpm --filter api test:e2e
curl -X POST http://localhost:3001/api/v1/legality/check -H 'Content-Type: application/json' \
  -d '{"proposed":{"reportAt":"2027-01-15T06:30:00+01:00","releaseAt":"2027-01-15T20:10:00+01:00","flightMinutes":420,"segments":4}}'
```

## Deploy

- **Vercel:** import the repo, root directory `apps/web`, env `NEXT_PUBLIC_API_URL` = the Render URL.
- **Render:** web service from the repo, root directory left empty.
  - Build: `corepack enable && pnpm install --frozen-lockfile && pnpm --filter api... build && pnpm --filter api db:deploy`
  - Start: `pnpm --filter api start`
  - Env: everything in `.env.example` under API, with real secrets.

## Roadmap

1. **Foundations:** schedule, search, seat map, booking, payment (simulated), check-in.
2. **Crew:** rosters and the legality engine in the UI.
3. **Ops control centre:** live map, gates, turnarounds, delay detection, KPIs.
4. **Disruption engine:** recovery plans, approval, rollback, passenger rebooking offers.
5. **Polish:** end-to-end tests, demo video, guided tour.

Deliberately out of scope for now: overbooking, ancillaries (bags, meals), loyalty earning, multi-currency payments.

## Decisions

See [`docs/adr`](docs/adr) for the reasoning behind the main choices.

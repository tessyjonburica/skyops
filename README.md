# SkyOps

A working mini airline platform. Passengers book flights, crew are rostered within duty and rest limits,
an operations control centre watches the network live, and when a disruption hits, SkyOps proposes a
full recovery plan (crew swaps, passenger rebooking, gate changes) that a controller approves in one click.

SkyOps Air is a fictional airline based in Lagos (LOS), with a schedule modelled on real Nigerian routes.

> **Status:** Phases 1 to 3 built: booking, crew rostering with legality, and the operations control
> centre (`/ops`). Next: the disruption recovery engine.

## Stack

| Layer     | Choice                                                  | Hosting (free)    |
| --------- | ------------------------------------------------------- | ----------------- |
| Web       | Next.js 16 (App Router), React 19, Tailwind 4, MapLibre | Vercel            |
| API       | NestJS 12 modular monolith, Socket.IO, pg-boss          | Render            |
| Database  | PostgreSQL via Prisma 7                                 | Neon              |
| Live data | OpenSky Network API                                     | —                 |
| Monorepo  | pnpm workspaces + Turborepo                             | GitHub Actions CI |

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
pnpm --filter api test:db                  # against a migrated Postgres in DATABASE_URL
curl 'http://localhost:3001/api/v1/flights/search?from=PHC&to=ACC&date=YYYY-MM-DD&pax=2'
# Seat map and a 10-minute hold (leg ids come from search results)
curl 'http://localhost:3001/api/v1/legs/<legId>/seatmap'
curl -X POST http://localhost:3001/api/v1/legs/<legId>/seats/hold -H 'Content-Type: application/json' \
  -d '{"party":{"adults":1,"infants":1},"seats":["12A"]}'
curl -X POST http://localhost:3001/api/v1/legality/check -H 'Content-Type: application/json' \
  -d '{"proposed":{"reportAt":"2027-01-15T06:30:00+01:00","releaseAt":"2027-01-15T20:10:00+01:00","flightMinutes":420,"segments":4}}'
```

After an API contract change, regenerate the web app's types from the OpenAPI document:

```bash
pnpm --filter api build && pnpm --filter api openapi:export && pnpm --filter web api:types
```

## Demo logins

The seed creates one shared account per role (`passenger@`, `agent@`, `scheduler@`, `ops@`,
`admin@demo.skyops.test`), all with the password `skyops-demo-2027`, also listed on `/login`.
Booking needs no account. The API uses short-lived JWT access tokens (15 min) and refresh
tokens (7 days); errors are RFC 9457 problem details (`application/problem+json`).

Demo accounts can't change their passwords. The shared demo returns to the seed every night at
03:00 Lagos time (`DEMO_RESET=nightly`, needs `JOBS=on`), and the admin page has a **Reset demo**
button (`POST /api/v1/admin/demo/reset`). A reset removes bookings and registered accounts, puts
flights back to plan and seeds again; it never touches the schema.

## Business clock

Every rule that depends on time (seat holds, payment and check-in windows, flight generation)
reads one injected clock, never `new Date()`; the `skyops/no-wall-clock` lint rule fails CI
otherwise. The header shows it as `14:35 LT · 13:35Z`. Signed in as ops or admin, you can run
it live, at 10x or 60x, or jump to a time (`POST /api/v1/clock`). It starts as `CLOCK_MODE`
says and goes back to that on restart.

## Ops control centre

Sign in as ops (`/ops`). The control centre shows alerts, a KPI strip (D15 on-time, delays,
cancellations, average delay, load factor, passengers affected), a map of the Lagos region and the
day's board. Click a flight for its turnaround and actions: delay (`D`), gate (`G`), move to the
next status, divert or cancel. A delay knocks on down the aircraft's day. **Gates** shows each
airport's gates over the day with conflicts and an auto-assign button; **Turnarounds** is a Gantt
per aircraft with each ground task.

The map polls OpenSky only while the page is open, through the API (see ADR 7). Set
`OPENSKY_CLIENT_ID`/`OPENSKY_CLIENT_SECRET` for 4,000 credits a day instead of 400. When OpenSky is
down or `OPS_FEED=replay`, the map plays `apps/api/replay/lagos-sample.json` (a synthetic sample;
record real traffic with `pnpm --filter api opensky:record`). SkyOps flights are simulated from the
schedule and labelled SIM. Updates reach the browser over Socket.IO (`/ops` namespace).

## Deploy

**Web on Vercel.** Import the repo with root directory `apps/web`. `apps/web/vercel.json` sets the
install and build commands (turbo builds `@skyops/domain` before Next.js). Env: `NEXT_PUBLIC_API_URL`
= the Render URL.

**API on Render.** New Web Service from this repo, runtime Node, root directory left empty.

| Setting           | Value                                                                                                                         |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Build command     | `corepack enable && pnpm install --frozen-lockfile --prod=false && pnpm --filter api... build && pnpm --filter api db:deploy` |
| Start command     | `pnpm --filter api start`                                                                                                     |
| Health check path | `/health`                                                                                                                     |

Env: everything under API in `.env.example` with real secrets, plus `NODE_VERSION=22` and
`SKIP_INSTALL_DEPS=true` (so Render doesn't run its own install before Corepack picks the pinned pnpm).
Leave `PORT` unset: Render provides it. `--prod=false` keeps devDependencies (Nest CLI, Prisma) installed when `NODE_ENV=production`. `WEB_ORIGIN` = the Vercel URL (comma-separate several).

Check: `GET /health` returns `{"status":"ok"}` and `GET /ready` returns `{"status":"ready"}` once Neon answers.

## Roadmap

1. **Foundations:** schedule, search, seat map, booking, payment (simulated), check-in.
2. **Crew:** rosters and the legality engine in the UI.
3. **Ops control centre:** live map, gates, turnarounds, delay detection, KPIs.
4. **Disruption engine:** recovery plans, approval, rollback, passenger rebooking offers.
5. **Polish:** end-to-end tests, demo video, guided tour.

Deliberately out of scope for now: overbooking, ancillaries (bags, meals), loyalty earning, multi-currency payments.

## Decisions

See [`docs/adr`](docs/adr) for the reasoning behind the main choices.

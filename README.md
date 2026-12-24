# SkyOps

A working mini airline platform. Passengers book flights, crew are rostered within duty and rest
limits, an operations control centre watches the network live, and when a flight is cancelled or badly
delayed, SkyOps proposes one recovery plan (crew swaps, passenger rebooking, gate changes) that a
controller approves in one click.

**[Live demo](https://skyops-liart.vercel.app)** · **[Watch the 100-second video](docs/demo/skyops-demo.mp4)** ·
[Architecture decisions](docs/adr) · [Brand guide](docs/brand.md)

On the demo, press **Take the 5-step tour**: it signs you in as each role in turn and points at what to
press. The free API sleeps at night (23:00 to 07:00 in Lagos), so a first visit then can take about a minute.

![A recovery plan: crew who would break their rest limits, each with a legal replacement](docs/images/recovery-plan.webp)

SkyOps Air is a fictional airline based in Lagos (LOS), with a schedule modelled on real routes. It is
not affiliated with any airline, and its legality rules are a labelled simplification.

## What it does

|                                                                                                                                                                      |                                                                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ![Ops control centre](docs/images/ops-centre.webp) **Operations control.** Live map, flight board, gates and turnarounds. A delay knocks on down the aircraft's day. | ![Rebooking order](docs/images/recovery-passengers.webp) **Rebooking in order.** Tight connections first, then special assistance, loyalty tier, fare and booking time. |
| ![Crew roster](docs/images/crew-roster.webp) **Crew legality.** Every duty is checked against FAA Part 117 (simplified), with the rule and the numbers.              | ![Passenger offer](docs/images/passenger-offer.webp) **The passenger chooses.** Keep the new flight, pick another, or take a refund or voucher.                         |

Booking works end to end too: search with connections, a seat map with 10-minute holds, fare rules,
simulated payment, changes and cancellations, check-in and a
[boarding pass](docs/images/boarding-pass.webp).

## Demo logins

One click on the [landing page](https://skyops-liart.vercel.app) signs you in as any role. The accounts
are shared and the data resets every night. Booking a flight needs no account.

| Role               | Email                        | Start at  |
| ------------------ | ---------------------------- | --------- |
| Passenger          | `passenger@demo.skyops.test` | `/search` |
| Ops controller     | `ops@demo.skyops.test`       | `/ops`    |
| Crew scheduler     | `scheduler@demo.skyops.test` | `/crew`   |
| Reservations agent | `agent@demo.skyops.test`     | `/agent`  |
| Admin              | `admin@demo.skyops.test`     | `/admin`  |

Once inside, the menu at the top right of every page switches role in one click, and `/demo/ops` (or
`passenger`, `crew`, `agent`, `admin`) is a link that opens the demo already signed in.

Password for all of them: `skyops-demo-2027`.

## Architecture

A modular monolith. Each module owns its tables and is reached only through its exported service or an
outbox event; a lint rule fails CI when a module imports another's internals.

```mermaid
flowchart LR
  web["Web app<br/>Next.js on Vercel"]
  subgraph api["API: NestJS on Render"]
    direction TB
    disruption["Disruption<br/>recovery plans"]
    ops["Ops<br/>board, gates, turnarounds"]
    crew["Crew<br/>rosters, swaps"]
    res["Reservations<br/>fares, seats, bookings"]
    schedule["Schedule<br/>flights, aircraft"]
    platform["Platform<br/>sign-in, audit, outbox"]
    disruption --> ops & crew & res
    ops --> crew & res & schedule
    crew --> schedule
    res --> schedule
  end
  legality["Legality engine<br/>pure TypeScript"]
  db[("Postgres on Neon")]
  sky["OpenSky Network"]
  web -- "REST, types from OpenAPI" --> api
  api -- "Socket.IO: positions, changes" --> web
  crew --> legality
  api --> db
  sky -- "positions, only while watched" --> ops
```

### How a disruption is recovered

```mermaid
sequenceDiagram
  actor C as Controller
  participant O as Ops
  participant D as Disruption
  participant M as Crew, reservations, gates
  actor P as Passenger
  C->>O: Cancel or delay a flight
  O->>D: disruption.raised (outbox)
  par in parallel
    D->>M: Who becomes illegal, and who can replace them?
    D->>M: Who needs a new flight, and in what order?
    D->>M: Which gates change?
  end
  D-->>C: One plan to review
  C->>D: Approve
  D->>D: Has anything changed since? If so, stop and rebuild
  D->>M: Apply everything in one transaction
  M-->>P: New flight, with a choice
  Note over C,P: Roll back is exact until a passenger answers
```

### The parts worth reading

| Problem                                           | How it is solved                                                                                                      | Where                                                                                                                                                                               |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two people want the last seat                     | Row locks and a database check. A test fires 50 bookings at once and expects one sale                                 | [`seat-inventory.ts`](apps/api/src/modules/reservations/seats/seat-inventory.ts), [test](apps/api/test/db/bookings.db-spec.ts)                                                      |
| Is this crew legal, and why not?                  | A pure engine with rules as data, which returns the rule and the numbers                                              | [`packages/legality`](packages/legality/src), [ADR 4](docs/adr/0004-rule-sets-as-data.md)                                                                                           |
| Three modules must change together, or not at all | One transaction, with a stored before-state for rollback and a fingerprint for stale plans                            | [`recovery.service.ts`](apps/api/src/modules/disruption/recovery.service.ts), [ADR 9](docs/adr/0009-disruption-recovery-engine.md)                                                  |
| A demo of a day that is always moving             | Every rule reads one injected clock that can run live, at 60x, or jump                                                | [ADR 5](docs/adr/0005-simulation-clock.md), [ADR 8](docs/adr/0008-ops-clock-and-knock-on-delays.md)                                                                                 |
| Free hosting that sleeps                          | Kept awake by day within the free hours, an outbox so no event is lost, and OpenSky polled only while someone watches | [ADR 3](docs/adr/0003-outbox-pattern.md), [ADR 6](docs/adr/0006-free-tier-hosting.md), [ADR 7](docs/adr/0007-opensky-poll-when-watched.md), [ADR 10](docs/adr/0010-awake-by-day.md) |

### Stack

Next.js 16, React 19, Tailwind 4 and MapLibre; NestJS 12, Socket.IO, Zod and Prisma 7; PostgreSQL. A
pnpm and Turborepo monorepo in strict TypeScript, tested with Vitest and Playwright on GitHub Actions.

```
apps/web            Next.js: (passenger) (agent) (crew) (ops) (admin), browser tests in e2e/
apps/api            NestJS: schedule, reservations, crew, ops, disruption, platform
packages/domain     shared enums, status machines, Zod schemas, the clock
packages/legality   crew legality engine, no framework
packages/ui         design tokens
docs                decisions, deployment, operating notes, demo video
```

## Run it locally

You need Node 22, pnpm (`corepack enable`) and a Postgres database: a local one, or a free
[Neon](https://neon.com) one. Copy `.env.example` to `apps/api/.env` and fill in the two database URLs,
then:

```bash
pnpm install
pnpm db:migrate && pnpm db:seed
pnpm dev                       # web on :3000, API docs on :3001/docs
```

## Tests

```bash
pnpm typecheck && pnpm lint && pnpm test && pnpm build
pnpm --filter api test:e2e
pnpm --filter api test:db      # needs a migrated Postgres in DATABASE_URL
pnpm --filter web test:e2e     # browser tests, see below
```

Tests go deepest where bugs hurt: the legality engine, seat inventory under load, and recovery plans.
The browser tests book a flight, cancel it as the controller, approve the plan and check that the
passenger is rebooked; others cover check-in, changes and refunds, crew legality and the guided tour.

They start their own web app (:3100) and API (:3101) and **wipe the demo data** in their database, so
they only accept a local one. Set it up once:

```bash
createdb skyops_e2e            # then set E2E_DATABASE_URL if it isn't skyops:skyops@localhost
pnpm --filter web exec playwright install chromium
# With DATABASE_URL and DIRECT_URL pointing at it:
pnpm --filter api db:deploy && pnpm db:seed
```

After an API contract change, regenerate the web app's types:

```bash
pnpm --filter api build && pnpm --filter api openapi:export && pnpm --filter web api:types
```

## More

- [Operating the demo](docs/operating.md): the clock, the nightly reset, the ops feed, the bad day.
- [Deploying](docs/deploy.md) on Vercel, Render and Neon.
- [Demo video and script](docs/demo/README.md).

**Next steps, left out on purpose:** overbooking, selling bags and meals, earning loyalty points,
multi-currency payments, and a Nigerian (NCAA) rule set.

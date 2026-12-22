# SkyOps: instructions for AI coding sessions

SkyOps is a portfolio-grade mini airline platform: reservations, crew legality, a live operations
control centre (OCC) and automatic disruption recovery. The full product and technical spec lives in
the "SkyOps product and technical spec" doc; this file is the short version every session must follow.

## Repo map

- `apps/web`: Next.js (App Router) on Vercel. Route groups: `(passenger)`, `(agent)`, `(crew)`, `(ops)`, `(admin)`.
- `apps/api`: NestJS modular monolith on Render. Modules in `src/modules/`: schedule, reservations, crew, ops, disruption, platform.
- `apps/api/prisma`: schema, migrations, deterministic seed. Prisma 7: DB URL lives in `prisma.config.ts`.
- `packages/domain`: shared enums, status machines, Zod schemas, the `Clock`.
- `packages/legality`: framework-free crew legality engine with tests. Keep it pure.
- `packages/ui`: design tokens (`tokens.css` for Tailwind, `tokens.ts` for JS).
- `apps/web/e2e`: browser tests of the main journeys. Guided tour steps: `apps/web/src/components/tour/steps.ts`; they point at `data-tour` attributes.
- `docs/adr`: architecture decision records. `docs/operating.md`, `docs/deploy.md`: how the demo runs.

## Commands

```bash
pnpm install
pnpm dev                 # web on :3000, api on :3001
pnpm typecheck && pnpm test && pnpm build
pnpm db:migrate          # prisma migrate dev (uses DIRECT_URL)
pnpm db:seed
pnpm --filter api test:e2e
pnpm --filter api test:db   # needs a migrated Postgres in DATABASE_URL (CI runs a postgres:18 service)
pnpm --filter web test:e2e  # Playwright; resets a local seeded DB (E2E_DATABASE_URL), starts its own servers
```

## Build rules (from the spec)

**Scope**

- Work only on the current phase. New ideas go to the "Later" column of the GitHub Projects board, not into code.
- Vertical slices: one feature end to end (DB → API → UI → test) before the next.
- Blocked for more than 2 hours: simplify, note the shortcut in the issue, move on.

**Workflow**

- One issue → one short-lived branch → one PR, merged within 1–2 days. Conventional commits: `feat(reservations): seat hold expiry`.
- CI (lint, typecheck, test, build) must pass before merge. `main` auto-deploys.
- Done = types pass, risky paths tested, deployed, demo-able.

**Code**

- TypeScript strict; no `any`. Shared types only in `packages/domain`.
- A module never reads or writes another module's tables. Use its exported service or an outbox event.
- Cross-module imports go through the module's `index.ts` only; the `skyops/module-boundaries` oxlint rule (`apps/api/lint/`) fails CI otherwise.
- Validate every boundary with Zod: request bodies, env vars (`apps/api/src/config/env.ts`), OpenSky responses.
- Data rules: times in UTC (`timestamptz`), money as integer minor units, ids as UUIDs, airport/aircraft codes uppercase.
- **Never call `new Date()` for business time.** Inject `CLOCK` (API) so the simulation clock and replay mode work.
- API is ESM: relative imports end in `.js`.

**Database**

- Every schema change is a Prisma migration; never edit an applied migration.
- Seed is deterministic (fixed Faker seed). Try migrations on the Neon `dev` branch first.
- Add DB-level guards in migrations where Prisma can't: `CHECK (sold BETWEEN 0 AND capacity)` on fare buckets.
- Cloud sessions can't download Prisma's engine: run the **Create migration** GitHub Action (`.github/workflows/create-migration.yml`), which pushes the new migration to a `migrations/<name>` branch. Apply it with `pnpm db:deploy`, or through the Neon connector while also inserting its row in `_prisma_migrations` (checksum = sha256 of `migration.sql`).
- Neon: project `dark-math-51492895`, default branch `production` (`br-empty-resonance-bhhc2ogm`), database `neondb`.

**API and frontend**

- Contract first: define DTOs and Swagger docs before the UI; generate web types from the OpenAPI spec.
- Follow `docs/brand.md`. Design tokens only, never raw hex; every dark area carries `on-dark`. Ops side is dark (`bg-ops-*`), passenger side light (`bg-light-*`).
- Status is never colour alone: icon + label (see `StatusBadge`).
- Times in ops views show local and UTC (`14:35 LT · 13:35Z`) in `.tabular` (monospace).

**Testing**

- Deepest where bugs hurt: legality engine (tests first), seat inventory concurrency, recovery plans. Light elsewhere.

**Secrets**

- Never commit `.env`. Keep `.env.example` current. Config is validated at startup.

## Domain facts

- SkyOps Air is fictional (internal ICAO `SKO`). It mirrors Air Peace routes from Lagos (Air Peace ICAO `APK`, callsign PEACE BIRD) but never uses Air Peace's name or logo.
- Default pilot rule set: FAA Part 117, simplified (`packages/legality/src/rule-sets.ts`). Cabin crew set is a labelled placeholder.
- Hub: LOS (Africa/Lagos, UTC+1, no daylight saving).

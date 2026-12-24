# Deploy

Everything runs on free tiers: Vercel (web), Render (API) and Neon (Postgres).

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

## Staying awake

Render's free plan stops the API after 15 minutes without a request. Between 07:00 and 23:00 Lagos
time the API visits its own `/health` every 10 minutes, so it stays up. Vercel's daily cron calls
`/wake` on the web app between 07:00 and 07:59 (and again after 14:00) to start it. Nothing to set
up: Render provides `RENDER_EXTERNAL_URL`, and `KEEP_AWAKE` changes the hours or turns it `off`.

Don't widen the hours to a full day. The 750 free hours a month are shared by every free service in
the Render workspace, and when they run out Render suspends all of them until the next month. 16
hours a day uses at most 496. See [ADR 10](adr/0010-awake-by-day.md).

The build packs the API into one file (`dist/server.mjs`, from `apps/api/scripts/bundle.mjs`), which
halves the work of starting up. The start command can also skip pnpm:
`cd apps/api && node dist/server.mjs`.

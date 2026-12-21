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

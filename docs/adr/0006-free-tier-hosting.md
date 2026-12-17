# 6. Zero-budget hosting, designed around sleep

**Status:** accepted

**Context.** No budget. Render's free web service sleeps after 15 minutes idle; Neon scales to zero; OpenSky has daily credits.

**Decision.** Vercel (web), Render (API), Neon (Postgres). The web app shows "Ops centre starting up…" while the API wakes. The OpenSky poller runs only while someone watches the ops room, and a replay mode serves recorded positions when live data is thin or unavailable.

**Consequences.** First load after idle is slow; everything after is fast. Upgrade path: an always-on VM running the same code with Docker Compose.

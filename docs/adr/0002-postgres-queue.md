# 2. Postgres-backed jobs (pg-boss) instead of Redis

**Status:** accepted

**Context.** BullMQ needs Redis and polls it constantly; the free Upstash tier allows 500K commands a month, which a busy queue uses up fast.

**Decision.** Use pg-boss on the same Neon database for background jobs, plus an outbox table for events.

**Consequences.** One fewer service and no extra bill. Throughput is lower than Redis, which is irrelevant at SkyOps scale. Can move to BullMQ on an always-on VM later.

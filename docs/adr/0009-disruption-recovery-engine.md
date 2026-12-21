# 9. One recovery plan per incident, applied in one transaction

**Status:** accepted

**Context.** A cancellation or long delay breaks crew legality, passenger itineraries and gate
plans at once, across three modules that must not touch each other's tables. A controller should
review one plan and approve it once, see it built quickly, and be able to undo it. Two controllers
may look at the same plan, and the data under a plan keeps moving while it waits.

**Decision.**

- **Detection.** Ops records disruptions and raises `disruption.raised` through the outbox
  (ADR 3). Disruptions raised together share an `incidentId`, so the bad day's cancellation and
  delay give one plan. Knock-on delays are logged, not raised: the root delay's plan covers the
  aircraft's later legs.
- **Planning.** The disruption module asks each module's public service in parallel
  (`Promise.all`): crew (who turns illegal; replacements from standby, then day off, checked by the
  legality engine), reservations (who is affected, seats left) and ops (gate moves). Passenger
  planning is a pure function: priority is tight connection, special service request, tier, fare
  class, then booking time; same-route flights first, then via the LOS hub; never oversell; keep a
  party together unless only a split fits; nothing arriving within 24 h means refund or voucher.
- **Idempotent proposing.** Plan creation takes a Postgres advisory lock on the incident and
  re-checks for a live plan, so the outbox handler and the caller can race safely.
- **Locking.** The first controller to open a plan holds it for 15 minutes (`lockedById`,
  `lockedAt`, one atomic update). Others can read it but not apply it.
- **Staleness.** A plan stores a fingerprint (FNV-1a) of the versions and statuses of its legs,
  bookings and crew assignments. Approve re-computes it under a row lock; a mismatch marks the plan
  STALE, applies nothing and offers a regenerate.
- **Apply.** One `prisma.$transaction` runs each module's `…In(tx)` / `apply(tx)` method: crew
  swaps, rebookings with offers, gate moves, audit rows and outbox events. Each step returns a
  "before" record kept in `beforeState`.
- **Rollback.** Replays the before records in reverse in one transaction. It is refused once a
  passenger has answered an offer or a touched flight has left, because undoing would break a
  promise already made.
- **Offers.** Passengers keep the proposed flight, pick one of up to three alternatives, or take a
  refund or a voucher worth 120%. No answer by the deadline (departure minus 2 h) keeps the new
  flight, or refunds when there is none. Deadlines are swept on the outbox safety poll.

**Simplifications.** Outstation reserves and deadheading are listed as options on unresolved crew
lines rather than searched. Tails are not swapped. Event-driven work runs on the outbox relay, not
pg-boss (ADR 2), since one API instance serves the demo.

**Consequences.** The modules stay independent but commit together, so a plan is never half applied.
Rollback is exact while nothing has been promised to a passenger. The planner is fast (well under
a second for the bad day), and its rules are unit-tested as pure functions.

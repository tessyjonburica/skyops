# 1. One NestJS app split into domain modules

**Status:** accepted

**Context.** Airline systems are separate products in real life (reservations, crew, operations). Running five services on free hosting is not possible, and would add network failure modes without teaching much.

**Decision.** One deployable NestJS app with a module per domain (schedule, reservations, crew, ops, disruption, platform). Modules never read each other's tables; they call exported services or react to outbox events.

**Consequences.** Cheap to run and easy to debug. Any module could later become its own service, because the boundaries are already enforced.

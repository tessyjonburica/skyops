# 5. All business time comes from an injectable clock

**Status:** accepted

**Context.** Flights happen in real time; a demo at night shows a frozen board. Time-based rules are also hard to test with the system clock.

**Decision.** Every service reads time from `CLOCK` (`Clock` in `@skyops/domain`): the system clock in live mode, `SimulationClock` (speed and jump-to-time) in sim mode. `new Date()` for business time is not allowed.

**Consequences.** Demos can run a whole day in minutes, and tests freeze time with `FixedClock`.

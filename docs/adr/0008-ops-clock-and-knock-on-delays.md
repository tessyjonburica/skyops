# 8. A lazy ops clock moves flights; delays only push later

**Status:** accepted

**Context.** Flights need to move through their lifecycle (boarding, departed, airborne, landed,
arrived) as business time passes, including when the simulation clock runs at 60x or jumps ahead.
The free API sleeps, so a job scheduler can't be relied on to fire at each flight's times.

**Decision.**

- One idempotent `OpsService.tick()` computes which lifecycle steps are due for legs near now and
  applies them in order, stamping each with the time it should have happened (so a jump catches
  up correctly). It runs, throttled to once every few seconds, whenever the board is read or the
  feed cycles. No timers per flight.
- Turnaround tasks (deboard, clean, cater, fuel, board) are planned as fixed shares of the aircraft
  type's minimum turnaround, stored when a turn comes near, and their actuals stamped as time passes.
- A delay propagates down the aircraft's day: each next leg can leave no earlier than the inbound's
  arrival plus the minimum turnaround. Propagation only ever moves estimates **later**, never earlier,
  and records a `Late inbound …` disruption on each knocked-on leg for the Phase 4 engine.
- Gates are allocated greedily: the smallest gate that fits, kept if it still works, 15-minute buffer
  between occupants, flights from boarding onward locked. Conflicts are surfaced, never silently fixed.

**Consequences.** Simple and correct under clock jumps, with no background work while nobody looks.
Flights far from now are not moved until someone views them; the board is always ticked before it
is read, so what a controller sees is current.

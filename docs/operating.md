# Operating the demo

How the running demo behaves: logins, the clock, the ops feed and recovery. For the pitch and a quick
start see the [README](../README.md); for hosting see [deploy.md](deploy.md).

## Demo logins

The seed creates one shared account per role (`passenger@`, `agent@`, `scheduler@`, `ops@`,
`admin@demo.skyops.test`), all with the password `skyops-demo-2027`, also listed on `/login`.
Booking needs no account.

The role menu at the top right of every page switches between them in one click. Each role returns
to the page it was on in that tab, and a page meant for another role offers to become that role in
place. To send someone straight into one role, share `/demo/passenger`, `/demo/ops`, `/demo/crew`,
`/demo/agent` or `/demo/admin`: the link signs them in.

The API uses short-lived JWT access tokens (15 min) and refresh
tokens (7 days); errors are RFC 9457 problem details (`application/problem+json`).

Demo accounts can't change their passwords. The shared demo returns to the seed every morning at
about 08:15 Lagos time (`DEMO_RESET=nightly`, needs `JOBS=on`), and the admin page has a **Reset demo**
button (`POST /api/v1/admin/demo/reset`). A reset removes bookings and registered accounts, puts
flights back to plan and seeds again; it never touches the schema.

## Business clock

Every rule that depends on time (seat holds, payment and check-in windows, flight generation)
reads one injected clock, never `new Date()`; the `skyops/no-wall-clock` lint rule fails CI
otherwise. The header shows it as `14:35 LT · 13:35Z`. Signed in as ops or admin, you can run
it live, at 10x or 60x, or jump to a time (`POST /api/v1/clock`). It starts as `CLOCK_MODE`
says and goes back to that on restart.

## Ops control centre

Sign in as ops (`/ops`). The control centre shows alerts, a KPI strip (D15 on-time, delays,
cancellations, average delay, load factor, passengers affected), a map of the Lagos region and the
day's board. Click a flight for its turnaround and actions: delay (`D`), gate (`G`), move to the
next status, divert or cancel. A delay knocks on down the aircraft's day. **Gates** shows each
airport's gates over the day with conflicts and an auto-assign button; **Turnarounds** is a Gantt
per aircraft with each ground task.

The map polls OpenSky only while the page is open, through the API (see ADR 7). Set
`OPENSKY_CLIENT_ID`/`OPENSKY_CLIENT_SECRET` for 4,000 credits a day instead of 400. When OpenSky is
down or `OPS_FEED=replay`, the map plays `apps/api/replay/lagos-sample.json` (a synthetic sample;
record real traffic with `pnpm --filter api opensky:record`). SkyOps flights are simulated from the
schedule and labelled SIM. Updates reach the browser over Socket.IO (`/ops` namespace).

## Disruption recovery

Sign in as ops and open **Recovery** (`/ops/recovery`), then press **Run the bad day**. SkyOps
cancels a morning Lagos–Abuja flight (technical fault) and delays an inbound flight by up to six
hours (air traffic flow), with passengers who need care on board: an unaccompanied minor, a
wheelchair passenger, Gold and Silver members, a family and two connections to Dubai.

In under a second the engine checks crew, passengers and gates in parallel and proposes one plan:

- **Crew** who would break their rest limits, each with a legal replacement from standby or a day off.
- **Passengers** in rebooking order (connections, special needs, tier, fare), moved to the earliest
  flight with seats, with alternatives; a refund or voucher when nothing arrives within 24 hours.
- **Gates** released or re-allocated.

Untick a line or pick another option, then **Approve and apply**: everything commits in one
transaction. **Roll back** undoes it exactly until a passenger answers. The first controller to open
a plan holds it; a plan built on data that has since changed is marked out of date and can be
rebuilt. Passengers see their offer on their booking page (`/booking/<ref>`) and can keep the new
flight, pick another, or take a refund or voucher. See ADR 9.

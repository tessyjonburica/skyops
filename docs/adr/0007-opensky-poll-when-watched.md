# 7. Poll OpenSky only while someone watches, with replay as the fallback

**Status:** accepted

**Context.** The ops map shows real traffic around Lagos from the OpenSky Network. OpenSky gives
anonymous clients 400 credits a day and registered ones 4,000; a box of 25 square degrees or less
costs one credit per call. A poller running all day every 15 seconds would spend 5,760 credits, and
Render's free API sleeps anyway. Credentials must never reach the browser.

**Decision.**

- The API polls OpenSky, never the browser. Credentials (`OPENSKY_CLIENT_ID`/`SECRET`, OAuth2 client
  credentials) live in the API's env; the token is cached for its 30 minutes.
- The poller runs only while at least one controller has the ops room open (Socket.IO room `ops`).
  The last viewer leaving stops it. Interval is `OPENSKY_POLL_SECONDS` (default 15).
- A 429 backs off for the `Retry-After` the server sends; any other failure backs off 60 seconds and
  switches the map to **replay** with a banner saying why.
- Replay serves a recorded file (`OPENSKY_REPLAY_FILE`, default the bundled `replay/lagos-sample.json`)
  indexed by business time, so it follows the simulation clock and loops. The bundled sample is
  synthetic (made-up callsigns and hex ids) because the build machine can't reach OpenSky;
  `pnpm --filter api opensky:record` records real traffic from any machine that can.
- SkyOps flights are fictional, so they appear as **simulated** positions along the great circle
  between airports whenever a leg is airborne, labelled SIM. A real callsign match (SKO or APK with
  the same number) replaces the simulated dot.
- Fictional tails have no `icao24`, so they can never collide with a real aircraft.

**Consequences.** Credits are spent only while the demo is being looked at (an hour of watching is
240 credits). The map always shows something, live or not, and says which. Live delay detection
(an airborne flight whose position predicts a late arrival) works on matched flights only.

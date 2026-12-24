# 10. Awake by day, asleep at night

**Status:** accepted (narrows ADR 6)

**Context.** Waking the free API takes about a minute, which is long enough to lose a visitor. Any request within 15 minutes keeps it up, but two free allowances limit that. Render gives 750 instance hours a month to the whole workspace and suspends every free service when they run out; one service running all day uses 744. Neon gives 100 compute-hours a month and suspends the database when they run out; at its smallest size that is 400 hours, and the outbox's five-minute safety poll was enough to stop it ever sleeping.

**Decision.** The API visits its own `/health` every 10 minutes from 07:00 to 23:00 Lagos time, at most 496 hours a month. Vercel's daily cron starts it in the morning. `/health` doesn't touch the database, and the outbox poll now runs only after someone has used the API, so Neon sleeps whenever nobody is around.

**Consequences.** Visitors by day skip the wake-up. At night the first visit still waits, with the same "starting up" message as before. The other free services in the workspace keep about 250 hours a month. An outside monitor would have done the pinging too, but it is one more account to look after.

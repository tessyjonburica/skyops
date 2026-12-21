/**
 * Deterministic seed: the demo looks the same after every reset (POST /api/v1/admin/demo/reset
 * and the nightly job run the same code, in src/demo/demo-seed.ts).
 * Phase 1 fills airports, aircraft types, fleet, routes and the recurring schedule for SkyOps Air,
 * which mirrors Air Peace (ICAO APK) routes from Lagos under its own fictional brand, then
 * generates 30 days of flight legs with Y/M/K/Q fare buckets, seats and a believable load, and
 * one demo login per role.
 *
 * Phase 2 adds ~70 crew, pairings and two weeks of rosters. The "bad day" disruption is staged on
 * demand (POST /api/v1/disruptions/bad-day, or "Run the bad day" in /ops/recovery), not seeded.
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { SimulationClock, systemClock } from '@skyops/domain';
import { loadEnv } from '../src/config/env.js';
import { seedDemo } from '../src/demo/demo-seed.js';
import { PrismaClient } from '../src/generated/prisma/client.js';

const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: process.env['DATABASE_URL'] ?? '',
  }),
});

/** Same clock rules as the API (ClockModule), so seeded legs start at the demo's "today". */
function seedClockNow(): Date {
  const env = loadEnv();
  return env.CLOCK_MODE === 'sim'
    ? new SimulationClock(new Date(env.SIM_START), env.SIM_SPEED).now()
    : systemClock.now();
}

async function main() {
  const s = await seedDemo(prisma, seedClockNow());
  console.log(
    `Seeded legs ${s.firstDate} to ${s.lastDate}: ${s.legsCreated} new (${s.legs} total), ` +
      `${s.fareBucketsLoaded} fare buckets loaded, ${s.seatsSold} seats sold, ${s.demoUsers} demo users, ` +
      `${s.crew} crew, ${s.pairings} pairings, ${s.rosterAssignments} roster assignments.`,
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

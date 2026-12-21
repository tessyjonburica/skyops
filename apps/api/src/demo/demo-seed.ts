import { addDays } from '@skyops/domain';
import type { PrismaClient } from '../generated/prisma/client.js';
import { seedCrew, wipeCrew } from '../modules/crew/index.js';
import { wipeRecoveryPlans } from '../modules/disruption/index.js';
import { wipeOps } from '../modules/ops/index.js';
import { seedDemoUsers, wipePlatform } from '../modules/platform/index.js';
import {
  loadFareBuckets,
  loadSeats,
  openFareBuckets,
  openSeatInventory,
  wipeReservations,
} from '../modules/reservations/index.js';
import {
  assignHorizonTails,
  findAircraftCabins,
  findFlightLegs,
  generateFlightLegs,
  LEG_HORIZON_DAYS,
  resetFlightLegs,
  seedNetwork,
} from '../modules/schedule/index.js';

export interface SeedSummary {
  firstDate: string;
  lastDate: string;
  legs: number;
  legsCreated: number;
  fareBucketsLoaded: number;
  seatsSold: number;
  demoUsers: number;
  crew: number;
  pairings: number;
  rosterAssignments: number;
}

/**
 * The deterministic demo seed: network, `days` days of legs from the clock's date with fare
 * buckets and seats, a believable load, and the demo logins. Idempotent; each module seeds its
 * own tables through its public API.
 */
export async function seedDemo(
  prisma: PrismaClient,
  now: Date,
  days = LEG_HORIZON_DAYS,
): Promise<SeedSummary> {
  await seedNetwork(prisma);
  const generated = await generateFlightLegs(prisma, now, days);
  const lastDate = addDays(generated.firstDate, days - 1);
  await assignHorizonTails(prisma, generated.firstDate, lastDate);
  const legs = await findFlightLegs(prisma, {
    fromDate: generated.firstDate,
    toDate: lastDate,
  });
  await openFareBuckets(prisma, legs);
  const fareBucketsLoaded = await loadFareBuckets(
    prisma,
    generated.firstDate,
    lastDate,
  );
  await openSeatInventory(
    prisma,
    legs,
    await findAircraftCabins(
      prisma,
      legs.map((l) => l.aircraftType),
    ),
  );
  const seatsSold = await loadSeats(prisma, generated.firstDate, lastDate);
  const demoUsers = await seedDemoUsers(prisma);
  const timeZones = new Map(legs.map((l) => [l.origin, l.originTimeZone]));
  const crew = await seedCrew(prisma, legs, generated.firstDate, timeZones);
  return {
    firstDate: generated.firstDate,
    lastDate,
    legs: legs.length,
    legsCreated: generated.created,
    fareBucketsLoaded,
    seatsSold,
    demoUsers,
    crew: crew.crew,
    pairings: crew.pairings,
    rosterAssignments: crew.assignments,
  };
}

export interface ResetSummary extends SeedSummary {
  bookingsRemoved: number;
  usersRemoved: number;
}

/**
 * Returns the shared demo to the seed without touching the schema: wipe what visitors did
 * (bookings, ops disruptions, registered accounts, audit trail), put legs back to plan, then seed
 * again.
 */
export async function resetDemo(
  prisma: PrismaClient,
  now: Date,
  days = LEG_HORIZON_DAYS,
): Promise<ResetSummary> {
  await wipeCrew(prisma);
  const { bookings } = await wipeReservations(prisma);
  await wipeRecoveryPlans(prisma);
  await wipeOps(prisma);
  const { users } = await wipePlatform(prisma);
  await resetFlightLegs(prisma);
  const seeded = await seedDemo(prisma, now, days);
  return { ...seeded, bookingsRemoved: bookings, usersRemoved: users };
}

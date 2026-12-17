import type { PrismaClient } from '../../generated/prisma/client.js';

/*
 * Demo data for reservations: a deterministic load on fare buckets and seats, and a wipe of
 * everything passengers did, so the demo can return to the seed.
 */

/**
 * A believable, deterministic load: cheaper buckets fill first, and about 1 flight in 30 is
 * sold out. hashtext() of flight number, date and class makes it repeatable on every reset.
 */
export async function loadFareBuckets(
  prisma: PrismaClient,
  fromDate: string,
  toDate: string,
): Promise<number> {
  return prisma.$executeRaw`
    UPDATE res_fare_buckets AS b
    SET sold = CASE
      WHEN abs(hashtext(l."flightNo" || l."serviceDate"::text)) % 30 = 0 THEN b.capacity
      ELSE LEAST(b.capacity, floor(b.capacity
        * (abs(hashtext(l."flightNo" || l."serviceDate"::text || b.code)) % 100) / 100.0
        * CASE b.code WHEN 'Q' THEN 1.3 WHEN 'K' THEN 0.9 WHEN 'M' THEN 0.6 ELSE 0.3 END)::int)
    END
    FROM schedule_flight_legs AS l
    WHERE b."legId" = l.id AND l."serviceDate" BETWEEN ${fromDate}::date AND ${toDate}::date`;
}

/**
 * Marks as many seats SOLD as the leg's fare buckets have sold, scattered deterministically
 * (hashtext of flight, date and seat), so the seat map agrees with search. Seats sold by an
 * earlier seed run (SOLD with no segment) are reopened first, so a re-run stays consistent.
 */
export async function loadSeats(
  prisma: PrismaClient,
  fromDate: string,
  toDate: string,
): Promise<number> {
  await prisma.$executeRaw`
    UPDATE res_seat_inventory AS s
    SET status = 'OPEN'
    FROM schedule_flight_legs AS l
    WHERE s."legId" = l.id AND s.status = 'SOLD' AND s."segmentId" IS NULL
      AND l."serviceDate" BETWEEN ${fromDate}::date AND ${toDate}::date`;
  return prisma.$executeRaw`
    WITH sold AS (
      SELECT b."legId", sum(b.sold) AS n
      FROM res_fare_buckets AS b
      JOIN schedule_flight_legs AS l ON l.id = b."legId"
      WHERE l."serviceDate" BETWEEN ${fromDate}::date AND ${toDate}::date
      GROUP BY b."legId"
    ),
    ranked AS (
      SELECT s."legId", s."seatNo", row_number() OVER (
        PARTITION BY s."legId"
        ORDER BY hashtext(l."flightNo" || l."serviceDate"::text || s."seatNo")
      ) AS rn
      FROM res_seat_inventory AS s
      JOIN schedule_flight_legs AS l ON l.id = s."legId"
      WHERE s.status = 'OPEN'
        AND l."serviceDate" BETWEEN ${fromDate}::date AND ${toDate}::date
    )
    UPDATE res_seat_inventory AS s
    SET status = 'SOLD'
    FROM ranked AS r JOIN sold ON sold."legId" = r."legId"
    WHERE s."legId" = r."legId" AND s."seatNo" = r."seatNo" AND r.rn <= sold.n`;
}

/**
 * Removes every booking and what hangs off it (passengers, segments, tickets, payments, offers)
 * and gives all seats and fares back: sold counts to 0, SOLD and HELD seats to OPEN. Blocked
 * seats stay blocked. Runs in one transaction.
 */
export async function wipeReservations(
  prisma: PrismaClient,
): Promise<{ bookings: number }> {
  return prisma.$transaction(
    async (tx) => {
      await tx.rebookingOffer.deleteMany();
      await tx.compensation.deleteMany();
      await tx.ticket.deleteMany();
      await tx.seatInventory.updateMany({
        where: { status: { in: ['SOLD', 'HELD'] } },
        data: {
          status: 'OPEN',
          segmentId: null,
          holdId: null,
          heldUntil: null,
        },
      });
      await tx.segment.updateMany({ data: { connectsToId: null } });
      await tx.segment.deleteMany();
      await tx.payment.deleteMany();
      await tx.passenger.updateMany({ data: { infantOfId: null } });
      await tx.passenger.deleteMany();
      const { count } = await tx.booking.deleteMany();
      await tx.fareBucket.updateMany({ data: { sold: 0 } });
      return { bookings: count };
    },
    { maxWait: 15_000, timeout: 120_000 },
  );
}

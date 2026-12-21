import {
  generateLocator,
  generateTicketNumber,
  infantFare,
} from '@skyops/domain';
import { randomInt, randomUUID } from 'node:crypto';
import type { PrismaClient } from '../../../generated/prisma/client.js';
import { recordAudit } from '../../platform/index.js';
import { sellCheapest, TX_OPTIONS } from '../bookings/booking-store.js';

/*
 * Ticketed demo bookings for the bad-day scenario: real passengers (with loyalty tiers, special
 * assistance and connections) on the flights it disrupts, so the recovery plan has people to
 * rebook in priority order. Sold like any booking: cheapest fare with room, seats from the front.
 */

export interface DemoPassenger {
  firstName: string;
  lastName: string;
  type?: 'ADT' | 'CHD' | 'INF';
  loyaltyTier?: 'NONE' | 'SILVER' | 'GOLD';
  ssrCodes?: string[];
}

export interface DemoBooking {
  /** One flight, or consecutive flights that connect. */
  legIds: string[];
  passengers: DemoPassenger[];
  email: string;
  userId?: string | null;
  createdAt: Date;
}

/** Creates TICKETED bookings; returns their locators. A full flight skips that booking. */
export async function createDemoBookings(
  prisma: PrismaClient,
  bookings: DemoBooking[],
  now: Date,
): Promise<string[]> {
  const out: string[] = [];
  for (const b of bookings) {
    const locator = await prisma.$transaction(async (tx) => {
      const seated = b.passengers.filter((p) => p.type !== 'INF').length;
      const sold = [];
      for (const legId of b.legIds) {
        const bucket = await sellCheapest(tx, legId, seated);
        if (!bucket) return null;
        const seats = await tx.$queryRaw<Array<{ seatNo: string }>>`
          SELECT "seatNo" FROM res_seat_inventory
          WHERE "legId" = ${legId}::uuid AND status = 'OPEN'
          ORDER BY (regexp_replace("seatNo", '\\D', '', 'g'))::int, "seatNo"
          LIMIT ${seated} FOR UPDATE SKIP LOCKED`;
        if (seats.length < seated) return null;
        sold.push({ legId, bucket, seats: seats.map((s) => s.seatNo) });
      }
      const fareOf = (p: DemoPassenger, price: number) =>
        p.type === 'INF' ? infantFare(price) : price;
      const total = sold.reduce(
        (sum, s) =>
          sum +
          b.passengers.reduce((n, p) => n + fareOf(p, s.bucket.priceMinor), 0),
        0,
      );
      const lead =
        b.passengers.find((p) => p.type !== 'INF' && p.type !== 'CHD') ??
        b.passengers[0];
      const booking = await tx.booking.create({
        data: {
          locator: generateLocator(randomInt),
          userId: b.userId ?? null,
          contactEmail: b.email,
          contactLastName: (lead?.lastName ?? '').toUpperCase(),
          status: 'TICKETED',
          totalMinor: total,
          currency: sold[0]?.bucket.currency ?? 'NGN',
          createdAt: b.createdAt,
        },
      });
      const ids: string[] = [];
      for (const p of b.passengers) {
        const adult = ids[0];
        const row = await tx.passenger.create({
          data: {
            bookingId: booking.id,
            firstName: p.firstName,
            lastName: p.lastName,
            type: p.type ?? 'ADT',
            loyaltyTier: p.loyaltyTier ?? 'NONE',
            ssrCodes: p.ssrCodes ?? [],
            infantOfId: p.type === 'INF' ? (adult ?? null) : null,
          },
        });
        ids.push(row.id);
      }
      // Last flight first, so each segment can point at the passenger's onward one.
      const onward: Array<string | null> = b.passengers.map(() => null);
      for (let l = sold.length - 1; l >= 0; l--) {
        const s = sold[l]!;
        let seat = 0;
        for (const [i, p] of b.passengers.entries()) {
          const seg = await tx.segment.create({
            data: {
              bookingId: booking.id,
              passengerId: ids[i]!,
              legId: s.legId,
              fareBucketId: s.bucket.id,
              fareMinor: fareOf(p, s.bucket.priceMinor),
              connectsToId: onward[i] ?? null,
            },
          });
          onward[i] = seg.id;
          if (p.type !== 'INF') {
            await tx.seatInventory.update({
              where: {
                legId_seatNo: { legId: s.legId, seatNo: s.seats[seat++]! },
              },
              data: {
                status: 'SOLD',
                segmentId: seg.id,
                holdId: null,
                heldUntil: null,
              },
            });
          }
          await tx.ticket.create({
            data: {
              number: generateTicketNumber(randomInt),
              passengerId: ids[i]!,
              segmentId: seg.id,
              issuedAt: b.createdAt,
            },
          });
        }
      }
      const id = randomUUID();
      await tx.payment.create({
        data: {
          id,
          bookingId: booking.id,
          amountMinor: total,
          currency: booking.currency,
          status: 'SUCCEEDED',
          idempotencyKey: `demo:${id}`,
          providerRef: `SIM-${id.slice(0, 8).toUpperCase()}`,
          cardLast4: '4242',
          createdAt: b.createdAt,
        },
      });
      await recordAudit(tx, {
        actorId: null,
        action: 'booking.created',
        entity: 'Booking',
        entityId: booking.id,
        after: { status: 'TICKETED', demo: 'bad-day', legIds: b.legIds },
        at: now,
      });
      return booking.locator;
    }, TX_OPTIONS);
    if (locator) out.push(locator);
  }
  return out;
}

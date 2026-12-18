import { ConflictException, NotFoundException } from '@nestjs/common';
import { legMachine, type LegStatus } from '@skyops/domain';
import type { PrismaClient } from '../../generated/prisma/client.js';
import { enqueueEvent, recordAudit } from '../platform/index.js';

export interface LegDelay {
  legId: string;
  /** Minutes late against the scheduled departure (and arrival). */
  minutes: number;
  cause: string;
  actorId: string | null;
  at: Date;
}

/**
 * Sets a leg's estimated departure and arrival `minutes` after schedule and marks it DELAYED,
 * with an audit row and a `leg.delayed` outbox event in the same transaction, so crew legality
 * (and later passenger recovery) react to it. Optimistic locking on the leg's version.
 */
export async function delayLeg(
  prisma: PrismaClient,
  d: LegDelay,
): Promise<{ etd: Date; eta: Date; version: number }> {
  return prisma.$transaction(async (tx) => {
    const leg = await tx.flightLeg.findUnique({ where: { id: d.legId } });
    if (!leg)
      throw new NotFoundException({ status: 404, title: 'No such flight' });
    const from = leg.status as LegStatus;
    if (!legMachine.canTransition(from, 'DELAYED')) {
      throw new ConflictException({
        status: 409,
        title: 'Cannot delay',
        detail: `${leg.flightNo} is ${from.toLowerCase()}; only a flight that has not left can be delayed.`,
      });
    }
    const etd = new Date(leg.std.getTime() + d.minutes * 60_000);
    const eta = new Date(leg.sta.getTime() + d.minutes * 60_000);
    const { count } = await tx.flightLeg.updateMany({
      where: { id: leg.id, version: leg.version },
      data: { status: 'DELAYED', etd, eta, version: { increment: 1 } },
    });
    if (count === 0) {
      throw new ConflictException({
        status: 409,
        title: 'Flight changed',
        detail:
          'Someone else changed this flight just now. Reload and try again.',
      });
    }
    const payload = {
      legId: leg.id,
      flightNo: leg.flightNo,
      minutes: d.minutes,
      cause: d.cause,
      etd: etd.toISOString(),
      eta: eta.toISOString(),
    };
    await recordAudit(tx, {
      actorId: d.actorId,
      action: 'leg.delayed',
      entity: 'flight_leg',
      entityId: leg.id,
      before: {
        status: from,
        etd: leg.etd?.toISOString() ?? null,
        eta: leg.eta?.toISOString() ?? null,
      },
      after: {
        status: 'DELAYED',
        etd: payload.etd,
        eta: payload.eta,
        cause: d.cause,
      },
      at: d.at,
    });
    await enqueueEvent(tx, { type: 'leg.delayed', payload, at: d.at });
    return { etd, eta, version: leg.version + 1 };
  });
}

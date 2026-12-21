import type { DisruptionType } from '@skyops/domain';
import type { PrismaClient } from '../../../generated/prisma/client.js';
import { enqueueEvent } from '../../platform/index.js';

/*
 * The disruption log (ops_disruptions). Every delay, cancellation and diversion is recorded
 * here. Root causes (a controller's action, a delay seen in live positions, the bad-day
 * scenario) also queue `disruption.raised` in the same transaction, which is what the
 * disruption engine builds a recovery plan from. Knock-on delays down a tail are recorded for
 * the log but raise nothing: the root's plan already covers them.
 */

export interface NewDisruption {
  legId: string;
  type: DisruptionType;
  minutes?: number | null;
  divertTo?: string | null;
  cause: string;
  source: 'MANUAL' | 'DETECTED';
}

export interface DisruptionRow {
  id: string;
  legId: string;
  type: DisruptionType;
  minutes: number | null;
  divertTo: string | null;
  cause: string;
  source: 'MANUAL' | 'DETECTED';
  incidentId: string | null;
  createdAt: Date;
}

/**
 * Records disruptions in one transaction. With `raise`, each one queues `disruption.raised`
 * (carrying the incident id, so disruptions raised together get one plan).
 */
export async function recordDisruptions(
  prisma: PrismaClient,
  rows: NewDisruption[],
  opts: { at: Date; raise: boolean; incidentId?: string },
): Promise<string[]> {
  if (rows.length === 0) return [];
  return prisma.$transaction(async (tx) => {
    const ids: string[] = [];
    for (const r of rows) {
      const d = await tx.disruption.create({
        data: {
          legId: r.legId,
          type: r.type,
          minutes: r.minutes ?? null,
          divertTo: r.divertTo ?? null,
          cause: r.cause,
          source: r.source,
          incidentId: opts.incidentId ?? null,
          createdAt: opts.at,
        },
      });
      ids.push(d.id);
      if (opts.raise) {
        await enqueueEvent(tx, {
          type: 'disruption.raised',
          payload: {
            disruptionId: d.id,
            legId: r.legId,
            type: r.type,
            minutes: r.minutes ?? null,
            incidentId: opts.incidentId ?? null,
          },
          at: opts.at,
        });
      }
    }
    return ids;
  });
}

/** Disruptions by id, oldest first. */
export async function findDisruptions(
  prisma: PrismaClient,
  where: { ids?: string[]; incidentId?: string; since?: Date },
): Promise<DisruptionRow[]> {
  return prisma.disruption.findMany({
    where: {
      ...(where.ids && { id: { in: where.ids } }),
      ...(where.incidentId && { incidentId: where.incidentId }),
      ...(where.since && { createdAt: { gte: where.since } }),
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
}

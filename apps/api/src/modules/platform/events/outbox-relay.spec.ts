import { FixedClock } from '@skyops/domain';
import type { PrismaService } from '../../../database/prisma.service.js';
import { OutboxRelay } from './outbox-relay.js';

interface Row {
  id: bigint;
  type: string;
  payload: unknown;
  publishedAt: Date | null;
}

/** Just enough of Prisma's outbox table, in memory. */
function relayWith(rows: Row[]) {
  const outboxEvent = {
    findMany: ({
      where,
      take,
    }: {
      where: { id: { notIn: bigint[] } };
      take: number;
    }) =>
      Promise.resolve(
        rows
          .filter((r) => !r.publishedAt && !where.id.notIn.includes(r.id))
          .slice(0, take),
      ),
    update: ({
      where,
      data,
    }: {
      where: { id: bigint };
      data: { publishedAt: Date };
    }) => {
      rows.find((r) => r.id === where.id)!.publishedAt = data.publishedAt;
      return Promise.resolve();
    },
  };
  return new OutboxRelay(
    { outboxEvent } as unknown as PrismaService,
    new FixedClock(new Date('2027-01-15T05:00:00Z')),
  );
}

const rows = (types: string[]): Row[] =>
  types.map((type, i) => ({
    id: BigInt(i + 1),
    type,
    payload: {},
    publishedAt: null,
  }));

describe('OutboxRelay', () => {
  it('carries on past a failing event and retries it on the next drain', async () => {
    const events = rows(['good', 'bad', ...Array<string>(60).fill('good')]);
    const relay = relayWith(events);
    let broken = true;
    const seen: string[] = [];
    relay.on('good', (e) => {
      seen.push(String(e.id));
      return Promise.resolve();
    });
    relay.on('bad', () =>
      broken ? Promise.reject(new Error('no luck')) : Promise.resolve(),
    );

    expect(await relay.drain()).toBe(61);
    expect(seen).toHaveLength(61);
    expect(events.filter((e) => !e.publishedAt).map((e) => e.type)).toEqual([
      'bad',
    ]);

    broken = false;
    expect(await relay.drain()).toBe(1);
    expect(events.every((e) => e.publishedAt)).toBe(true);
  });
});

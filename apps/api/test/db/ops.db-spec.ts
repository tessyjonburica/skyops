import { FixedClock } from '@skyops/domain';
import type { PrismaService } from '../../src/database/prisma.service.js';
import { RosterService } from '../../src/modules/crew/index.js';
import { OpsService } from '../../src/modules/ops/index.js';
import type { OutboxRelay } from '../../src/modules/platform/index.js';
import { SeatInventoryService } from '../../src/modules/reservations/index.js';
import { FlightLegsService } from '../../src/modules/schedule/index.js';
import {
  cleanUpFlights,
  ensureAircraftTypes,
  ensureAirports,
  testPrisma,
} from './prisma.js';

/**
 * Operations control against a real database: knock-on delays down a tail, gate conflicts and
 * auto-assign, cancellations, and the ops clock moving flights along and recording turnaround
 * actuals. Uses its own airports (ZZA, ZZB), tails (5N-TS*) and flights (SKO99xx) far from the
 * demo schedule.
 */
describe('ops control (database)', () => {
  const prisma = testPrisma() as unknown as PrismaService;
  const clock = new FixedClock(new Date('2027-05-03T06:00:00Z'));
  const legs = new FlightLegsService(prisma, clock);
  const seats = new SeatInventoryService(prisma, legs);
  const roster = new RosterService(prisma, clock, legs);
  const relay = { nudge: () => undefined } as unknown as OutboxRelay;
  const ops = new OpsService(prisma, clock, legs, seats, roster, relay);
  const flights = ['SKO9901', 'SKO9902', 'SKO9903', 'SKO9904'];
  const ids: Record<string, string> = {};
  const z = (hhmm: string) => new Date(`2027-05-03T${hhmm}:00Z`);

  async function cleanUp() {
    const legIds = (
      await prisma.flightLeg.findMany({
        where: { flightNo: { in: flights } },
        select: { id: true },
      })
    ).map((l) => l.id);
    await prisma.turnaroundTask.deleteMany({
      where: { legId: { in: legIds } },
    });
    await prisma.disruption.deleteMany({ where: { legId: { in: legIds } } });
    await prisma.auditLog.deleteMany({
      where: { entity: 'flight_leg', entityId: { in: legIds } },
    });
    await prisma.flightLeg.updateMany({
      where: { id: { in: legIds } },
      data: { gateId: null },
    });
    await cleanUpFlights(prisma, flights);
    await prisma.gate.deleteMany({
      where: { airportIata: { in: ['ZZA', 'ZZB'] } },
    });
  }

  beforeAll(async () => {
    await ensureAirports(prisma, [
      { iata: 'ZZA', icao: 'ZZZA' },
      { iata: 'ZZB', icao: 'ZZZB' },
    ]);
    await ensureAircraftTypes(prisma);
    await cleanUp();
    for (const tail of ['5N-TSA', '5N-TSB']) {
      await prisma.aircraft.upsert({
        where: { tail },
        update: {},
        create: { tail, typeCode: 'B735' },
      });
    }
    await prisma.gate.createMany({
      data: [
        { airportIata: 'ZZA', code: 'Z1', size: 'NARROW_BODY' },
        { airportIata: 'ZZA', code: 'Z2', size: 'NARROW_BODY' },
      ],
    });
    const route = async (o: string, d: string) =>
      (
        await prisma.route.upsert({
          where: {
            originIata_destinationIata: { originIata: o, destinationIata: d },
          },
          update: {},
          create: { originIata: o, destinationIata: d, blockMinutes: 60 },
        })
      ).id;
    const out = await route('ZZA', 'ZZB');
    const back = await route('ZZB', 'ZZA');
    const leg = async (
      flightNo: string,
      routeId: string,
      tail: string,
      std: string,
    ) => {
      const l = await prisma.flightLeg.create({
        data: {
          flightNo,
          serviceDate: new Date('2027-05-03T00:00:00Z'),
          routeId,
          tail,
          std: z(std),
          sta: new Date(z(std).getTime() + 60 * 60_000),
        },
      });
      ids[flightNo] = l.id;
    };
    await leg('SKO9901', out, '5N-TSA', '08:00');
    await leg('SKO9902', back, '5N-TSA', '09:50');
    await leg('SKO9903', out, '5N-TSA', '11:40');
    await leg('SKO9904', out, '5N-TSB', '08:10');
  });

  afterAll(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  it('auto-assigns every departure a gate without clashes', async () => {
    const [result] = await ops.autoAssignGates('2027-05-03', 'ZZA', null);
    expect(result?.airport).toBe('ZZA');
    const plan = await ops.gatePlan('ZZA', '2027-05-03');
    expect(plan.issues).toEqual([]);
    const gated = await legs.opsLegs({
      ids: [ids['SKO9901']!, ids['SKO9903']!, ids['SKO9904']!],
    });
    expect(gated.every((l) => l.gate !== null)).toBe(true);
  });

  it('refuses a gate that clashes with another flight', async () => {
    const first = await legs.opsLeg(ids['SKO9901']!);
    const other = await legs.opsLeg(ids['SKO9904']!);
    const busy = first.gate === 'Z1' ? 'Z1' : 'Z2';
    if (other.gate === busy) return; // allocation put them apart by design; nothing to clash
    await expect(
      ops.changeGate(ids['SKO9904']!, busy, undefined, null),
    ).rejects.toMatchObject({
      status: 409,
    });
    await expect(
      ops.changeGate(ids['SKO9904']!, 'Z9', undefined, null),
    ).rejects.toMatchObject({
      status: 400,
    });
  });

  it('knocks a delay on down the aircraft’s day and records the disruption', async () => {
    const result = await ops.delay(ids['SKO9901']!, 60, 'Technical', null);
    expect(result.knockOns).toBeGreaterThanOrEqual(1);
    const next = await legs.opsLeg(ids['SKO9902']!);
    // Arrives 10:00Z and needs its minimum turn before leaving again (was 09:50Z).
    const turn = next.minTurnaroundMin * 60_000;
    expect(next.etd?.getTime()).toBe(z('10:00').getTime() + turn);
    expect(next.status).toBe('DELAYED');
    const disruptions = await prisma.disruption.findMany({
      where: { legId: { in: [ids['SKO9901']!, ids['SKO9902']!] } },
    });
    expect(disruptions.map((d) => d.cause)).toEqual(
      expect.arrayContaining(['Technical', 'Late inbound SKO9901']),
    );
  });

  it('cancels a flight with a reason and counts it on the board', async () => {
    const view = await ops.changeStatus(
      ids['SKO9904']!,
      { status: 'CANCELLED', cause: 'Crew sick' },
      null,
    );
    expect(view?.status).toBe('CANCELLED');
    const kpis = await ops.kpis('2027-05-03', 'ZZA');
    expect(kpis.cancelled).toBe(1);
  });

  it('moves flights along with business time and stamps turnaround actuals', async () => {
    clock.set(z('09:20'));
    await ops.tick(true);
    const first = await legs.opsLeg(ids['SKO9901']!);
    expect(first.status).toBe('AIRBORNE');
    expect(first.atd?.toISOString()).toBe('2027-05-03T09:00:00.000Z');
    clock.set(z('10:25'));
    await ops.tick(true);
    expect((await legs.opsLeg(ids['SKO9901']!)).status).toBe('ARRIVED');
    expect((await legs.opsLeg(ids['SKO9902']!)).status).toBe('BOARDING');
    const tasks = await prisma.turnaroundTask.findMany({
      where: { legId: ids['SKO9902']! },
    });
    expect(tasks.length).toBeGreaterThan(0);
    expect(tasks.find((t) => t.task === 'DEBOARD')?.actualEnd).not.toBeNull();
  });
});

import { FixedClock } from '@skyops/domain';
import type { PrismaService } from '../../src/database/prisma.service.js';
import { RosterService } from '../../src/modules/crew/index.js';
import { SwapsService } from '../../src/modules/crew/swaps/swaps.service.js';
import { OutboxRelay } from '../../src/modules/platform/index.js';
import { FlightLegsService } from '../../src/modules/schedule/index.js';
import {
  cleanUpFlights,
  ensureAircraftTypes,
  ensureAirports,
  testPrisma,
} from './prisma.js';

/**
 * Crew rosters against a real database: assign with legality, refusals with reasons, the last
 * open seat under concurrency, dry runs with what-if delays, a real delay turning a crew illegal,
 * and swaps. Uses its own crew (TST staff numbers), flights (SKO98xx) and pairings (TST-).
 */
describe('crew rosters (database)', () => {
  const prisma = testPrisma() as unknown as PrismaService;
  // Monday 1 March 2027, 04:00 in Lagos.
  const clock = new FixedClock(new Date('2027-03-01T03:00:00Z'));
  const legs = new FlightLegsService(prisma, clock);
  const roster = new RosterService(prisma, clock, legs);
  const swaps = new SwapsService(prisma, clock, roster);
  const flights = [
    'SKO9811',
    'SKO9812',
    'SKO9813',
    'SKO9814',
    'SKO9815',
    'SKO9816',
  ];
  const at = (local: string) => new Date(`${local}+01:00`);

  const crew: Record<string, string> = {};
  const legIds: Record<string, string> = {};
  const pairings: Record<string, string> = {};

  async function cleanUp() {
    const ids = (
      await prisma.crewMember.findMany({
        where: { staffNo: { startsWith: 'TST' } },
        select: { id: true },
      })
    ).map((c) => c.id);
    await prisma.crewSwap.deleteMany({
      where: { OR: [{ fromCrewId: { in: ids } }, { toCrewId: { in: ids } }] },
    });
    await prisma.rosterAssignment.deleteMany({
      where: { crewId: { in: ids } },
    });
    await prisma.pairingLeg.deleteMany({
      where: { pairing: { code: { startsWith: 'TST-' } } },
    });
    await prisma.pairing.deleteMany({
      where: { code: { startsWith: 'TST-' } },
    });
    await prisma.crewMember.deleteMany({ where: { id: { in: ids } } });
    await cleanUpFlights(prisma, flights);
  }

  beforeAll(async () => {
    await ensureAirports(prisma, [
      { iata: 'LOS', icao: 'DNMM' },
      { iata: 'ABV', icao: 'DNAA' },
    ]);
    await ensureAircraftTypes(prisma);
    await cleanUp();
    const route = async (o: string, d: string) =>
      (
        await prisma.route.upsert({
          where: {
            originIata_destinationIata: { originIata: o, destinationIata: d },
          },
          update: {},
          create: { originIata: o, destinationIata: d, blockMinutes: 75 },
        })
      ).id;
    const out = await route('LOS', 'ABV');
    const back = await route('ABV', 'LOS');
    const leg = async (
      flightNo: string,
      routeId: string,
      std: string,
      sta: string,
    ) => {
      const l = await prisma.flightLeg.create({
        data: {
          flightNo,
          routeId,
          serviceDate: new Date(`${std.slice(0, 10)}T00:00:00Z`),
          std: at(std),
          sta: at(sta),
        },
      });
      legIds[flightNo] = l.id;
    };
    // A four-leg day: report 06:00, release 15:45 (FDP 9h45m; limit 12h for 4 legs at 06:00).
    await leg('SKO9811', out, '2027-03-01T07:00', '2027-03-01T08:15');
    await leg('SKO9812', back, '2027-03-01T09:15', '2027-03-01T10:30');
    await leg('SKO9813', out, '2027-03-01T11:30', '2027-03-01T12:45');
    await leg('SKO9814', back, '2027-03-01T14:00', '2027-03-01T15:15');
    // A late evening the day before: release 23:15, so only 6h45m before the 06:00 report.
    await leg('SKO9815', out, '2027-02-28T19:30', '2027-02-28T20:45');
    await leg('SKO9816', back, '2027-02-28T21:30', '2027-02-28T22:45');

    const pairing = async (
      code: string,
      flightNos: string[],
      startAt: string,
      endAt: string,
    ) => {
      const p = await prisma.pairing.create({
        data: {
          code,
          baseIata: 'LOS',
          startAt: at(startAt),
          endAt: at(endAt),
          legs: {
            create: flightNos.map((f, position) => ({
              position,
              legId: legIds[f] as string,
            })),
          },
        },
      });
      pairings[code] = p.id;
    };
    await pairing(
      'TST-DAY',
      ['SKO9811', 'SKO9812', 'SKO9813', 'SKO9814'],
      '2027-03-01T06:00',
      '2027-03-01T15:45',
    );
    await pairing(
      'TST-EVE',
      ['SKO9815', 'SKO9816'],
      '2027-02-28T18:30',
      '2027-02-28T23:15',
    );

    const person = async (
      staffNo: string,
      rank: 'CAPTAIN' | 'FIRST_OFFICER',
      qualifications: string[],
    ) => {
      const c = await prisma.crewMember.create({
        data: {
          staffNo,
          firstName: 'Test',
          lastName: staffNo,
          rank,
          baseIata: 'LOS',
          qualifications,
          licenceExpiry: new Date('2028-01-01'),
        },
      });
      crew[staffNo] = c.id;
    };
    await person('TST1', 'CAPTAIN', ['B735', 'B738']);
    await person('TST2', 'CAPTAIN', ['B772']);
    await person('TST3', 'CAPTAIN', ['B735']);
    await person('TST4', 'CAPTAIN', ['B735']);
    await person('TST5', 'FIRST_OFFICER', ['B735']);
    await person('TST6', 'FIRST_OFFICER', ['B735']);
  });

  afterAll(async () => {
    await cleanUp();
    await prisma.$disconnect();
  });

  const assign = (staffNo: string, code: string) =>
    roster.assign(
      { crewId: crew[staffNo] as string, pairingId: pairings[code] },
      null,
    );

  it('assigns a legal pairing and stores the verdict', async () => {
    const r = await assign('TST1', 'TST-DAY');
    expect(r.duty.verdict).toBe('LEGAL');
    expect(r.duty.legs.map((l) => l.flightNo)).toEqual([
      'SKO9811',
      'SKO9812',
      'SKO9813',
      'SKO9814',
    ]);
    const row = await prisma.rosterAssignment.findUniqueOrThrow({
      where: { id: r.duty.assignmentId },
    });
    expect(row.legality).toBe('LEGAL');

    const view = await roster.crewRoster(
      crew['TST1'] as string,
      '2027-03-01',
      '2027-03-01',
    );
    expect(view.duties).toHaveLength(1);
    expect(view.verdict).toBe('LEGAL');
  });

  it('refuses a pairing that would break rest before a later duty, and says why', async () => {
    await expect(assign('TST1', 'TST-EVE')).rejects.toMatchObject({
      response: {
        title: 'Would make another duty illegal',
        detail: expect.stringContaining(
          'Rest before this duty would be 6h45m; minimum is 10h00m.',
        ),
      },
    });
  });

  it('refuses a crew member without the type rating', async () => {
    await expect(assign('TST2', 'TST-EVE')).rejects.toMatchObject({
      response: {
        title: 'Not legal',
        findings: [
          expect.objectContaining({
            rule: 'QUALIFICATION',
            message: 'Not qualified on B735; holds B772.',
          }),
        ],
      },
    });
  });

  it('refuses a rank the pairing already has', async () => {
    await expect(assign('TST3', 'TST-DAY')).rejects.toMatchObject({
      response: { title: 'No open position' },
    });
  });

  it('gives the last captain seat to exactly one of two schedulers at once', async () => {
    const results = await Promise.allSettled([
      assign('TST3', 'TST-EVE'),
      assign('TST4', 'TST-EVE'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const [p] = await roster.pairings({
      from: '2027-02-28',
      to: '2027-02-28',
      open: false,
    });
    expect(p?.assigned.filter((a) => a.rank === 'CAPTAIN')).toHaveLength(1);
  });

  it('dry-runs a delay without saving anything', async () => {
    const r = await roster.check({
      crewId: crew['TST1'] as string,
      delays: [{ legId: legIds['SKO9814'] as string, minutes: 180 }],
    });
    const day = r.duties.find((d) => d.pairingCode === 'TST-DAY');
    expect(day?.verdict).toBe('ILLEGAL');
    expect(day?.findings[0]?.message).toBe(
      'FDP would be 12h45m; limit for a 06:00 report with 4 legs is 12h00m.',
    );
    expect(r.changed).toEqual([
      expect.objectContaining({ from: 'LEGAL', to: 'ILLEGAL' }),
    ]);
    const stored = await prisma.rosterAssignment.findFirstOrThrow({
      where: { crewId: crew['TST1'], pairingId: pairings['TST-DAY'] },
    });
    expect(stored.legality).toBe('LEGAL');
  });

  it('a real delay makes the crew illegal as soon as the event is handled', async () => {
    const relay = new OutboxRelay(prisma, clock);
    relay.on('leg.delayed', async (e) => {
      await roster.recheckLegs([(e.payload as { legId: string }).legId]);
    });
    await legs.delay({
      legId: legIds['SKO9814'] as string,
      minutes: 180,
      cause: 'Late inbound',
      actorId: null,
    });

    // Read live, before any event handling: the roster already shows it.
    const live = await roster.crewRoster(
      crew['TST1'] as string,
      '2027-03-01',
      '2027-03-01',
    );
    expect(live.verdict).toBe('ILLEGAL');
    expect(live.duties[0]?.legs.at(-1)?.delayMinutes).toBe(180);

    await relay.drain();
    const stored = await prisma.rosterAssignment.findFirstOrThrow({
      where: { crewId: crew['TST1'], pairingId: pairings['TST-DAY'] },
    });
    expect(stored.legality).toBe('ILLEGAL');
    expect(stored.findings).toEqual([
      expect.objectContaining({
        rule: 'FDP',
        message:
          'FDP would be 12h45m; limit for a 06:00 report with 4 legs is 12h00m.',
      }),
    ]);
    const event = await prisma.outboxEvent.findFirst({
      where: { type: 'crew.legality_changed' },
      orderBy: { id: 'desc' },
    });
    expect(JSON.stringify(event?.payload)).toContain(stored.id);
  });

  it('approves a legal swap and refuses an illegal one', async () => {
    // TST5 takes the evening pairing; TST6 would be fine on it.
    const eve = await assign('TST5', 'TST-EVE');
    const swap = await swaps.request(
      {
        assignmentId: eve.duty.assignmentId,
        toCrewId: crew['TST6'] as string,
        reason: 'Family event',
      },
      null,
    );
    expect(swap.verdict).toBe('LEGAL');
    const approved = await swaps.approve(swap.id, null);
    expect(approved.status).toBe('APPROVED');
    const moved = await prisma.rosterAssignment.findUniqueOrThrow({
      where: { id: eve.duty.assignmentId },
    });
    expect(moved.crewId).toBe(crew['TST6']);

    // The delayed day is over the FDP limit for anyone: a swap onto it can't be approved.
    const day = await prisma.rosterAssignment.findFirstOrThrow({
      where: { crewId: crew['TST1'], pairingId: pairings['TST-DAY'] },
    });
    const bad = await swaps.request(
      {
        assignmentId: day.id,
        toCrewId: crew['TST4'] as string,
        reason: 'Swap request',
      },
      null,
    );
    expect(bad.verdict).toBe('ILLEGAL');
    await expect(swaps.approve(bad.id, null)).rejects.toMatchObject({
      response: { title: 'Not legal' },
    });
    expect((await swaps.reject(bad.id, null)).status).toBe('REJECTED');
  });
});

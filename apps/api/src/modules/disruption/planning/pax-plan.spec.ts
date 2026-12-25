import {
  findJourneys,
  planPassengers,
  type PaxPlanInput,
  type PlanLeg,
  type PlanSegment,
} from './pax-plan.js';

const z = (dayHhmm: string) => new Date(`2027-01-${dayHhmm}:00Z`);
const NOW = z('15T05:00');

function leg(
  id: string,
  origin: string,
  destination: string,
  std: string,
  sta: string,
  over: Partial<PlanLeg> = {},
): PlanLeg {
  return {
    id,
    flightNo: id,
    origin,
    destination,
    std: z(std),
    sta: z(sta),
    etd: null,
    eta: null,
    status: 'SCHEDULED',
    ...over,
  };
}

let n = 0;
function pax(
  legId: string,
  over: {
    booking?: string;
    createdAt?: string;
    type?: 'ADT' | 'CHD' | 'INF';
    tier?: 'NONE' | 'SILVER' | 'GOLD';
    ssr?: string[];
    fare?: string;
    onward?: PlanSegment['onward'];
  } = {},
): PlanSegment {
  n += 1;
  const booking = over.booking ?? `b${n}`;
  return {
    segmentId: `s${n}`,
    legId,
    fareCode: over.fare ?? 'Q',
    fareMinor: 10_000,
    booking: {
      id: `${booking}-0000-0000`,
      locator: booking.toUpperCase().padEnd(6, 'X'),
      createdAt: z(over.createdAt ?? '01T00:00'),
      currency: 'NGN',
    },
    passenger: {
      id: `p${n}`,
      name: `Passenger ${n}`,
      type: over.type ?? 'ADT',
      loyaltyTier: over.tier ?? 'NONE',
      ssrCodes: over.ssr ?? [],
    },
    onward: over.onward ?? null,
  };
}

const cancelled = leg('X1', 'LOS', 'ABV', '15T10:00', '15T11:15', {
  status: 'CANCELLED',
});
const later = leg('A2', 'LOS', 'ABV', '15T14:00', '15T15:15');
const evening = leg('A3', 'LOS', 'ABV', '15T18:00', '15T19:15');
const tomorrow = leg('A4', 'LOS', 'ABV', '16T06:00', '16T07:15');

function input(
  segments: PlanSegment[],
  seats: Record<string, number>,
  candidates = [later, evening, tomorrow],
  extra: PlanLeg[] = [],
): PaxPlanInput {
  const all = [cancelled, ...candidates, ...extra];
  return {
    now: NOW,
    disrupted: [{ legId: 'X1', kind: 'CANCEL' }],
    segments,
    legs: new Map(all.map((l) => [l.id, l])),
    candidates,
    seatsLeft: new Map(Object.entries(seats)),
  };
}

describe('rebooking priority', () => {
  it('orders tight connection, special assistance, Gold, Silver, fare class, booking time', () => {
    const onward = { segmentId: 'on1', legId: 'C1', fareMinor: 5_000 };
    const connecting = leg('C1', 'ABV', 'KAN', '15T20:00', '15T21:00');
    const segments = [
      pax('X1', { booking: 'late', createdAt: '10T00:00' }),
      pax('X1', { booking: 'early', createdAt: '02T00:00' }),
      pax('X1', { booking: 'ymid', fare: 'Y', createdAt: '12T00:00' }),
      pax('X1', { booking: 'silver', tier: 'SILVER' }),
      pax('X1', { booking: 'gold', tier: 'GOLD' }),
      pax('X1', { booking: 'wchr', ssr: ['WCHR'] }),
      pax('X1', { booking: 'conn', onward }),
    ];
    const lines = planPassengers(
      input(segments, { A2: 50, A3: 50, A4: 50 }, undefined, [connecting]),
    );
    expect(lines.map((l) => l.locator.slice(0, 4))).toEqual([
      'CONN',
      'WCHR',
      'GOLD',
      'SILV',
      'YMID',
      'EARL',
      'LATE',
    ]);
    expect(lines.map((l) => l.priority)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(lines[0]?.reasons).toContain('Tight connection');
    expect(lines[1]?.reasons).toContain('WCHR');
  });

  it('proposes the earliest arrival first and keeps up to three alternatives', () => {
    const [line] = planPassengers(input([pax('X1')], { A2: 9, A3: 9, A4: 9 }));
    expect(line?.status).toBe('PROPOSED');
    expect(line?.options.map((o) => o.legIds[0])).toEqual(['A2', 'A3', 'A4']);
  });

  it('never moves anyone more than three hours earlier than they booked', () => {
    const tooEarly = leg('E1', 'LOS', 'ABV', '15T06:30', '15T07:45');
    const justBefore = leg('E2', 'LOS', 'ABV', '15T08:00', '15T09:15');
    const [line] = planPassengers(
      input([pax('X1')], { E1: 9, E2: 9, A2: 9 }, [
        tooEarly,
        justBefore,
        later,
      ]),
    );
    expect(line?.options.map((o) => o.legIds[0])).toEqual(['E2', 'A2']);
  });

  it('never oversells: higher priority passengers take the last seats', () => {
    const lines = planPassengers(
      input(
        [
          pax('X1', { booking: 'none' }),
          pax('X1', { booking: 'gold', tier: 'GOLD' }),
        ],
        { A2: 1, A3: 0, A4: 1 },
      ),
    );
    const byBooking = Object.fromEntries(
      lines.map((l) => [l.locator.slice(0, 4), l.options[0]?.legIds[0]]),
    );
    expect(byBooking).toEqual({ GOLD: 'A2', NONE: 'A4' });
  });

  it('keeps a party together, and splits it only when no flight has room for all', () => {
    const family = [
      pax('X1', { booking: 'fam' }),
      pax('X1', { booking: 'fam' }),
      pax('X1', { booking: 'fam', type: 'INF' }),
    ];
    const together = planPassengers(input(family, { A2: 1, A3: 2, A4: 9 }));
    expect(together).toHaveLength(1);
    expect(together[0]?.options[0]?.legIds).toEqual(['A3']);
    expect(together[0]?.passengers).toHaveLength(3);

    const split = planPassengers(
      input([pax('X1', { booking: 'big' }), pax('X1', { booking: 'big' })], {
        A2: 1,
        A3: 1,
        A4: 0,
      }),
    );
    expect(split).toHaveLength(2);
    expect(split.every((l) => l.split)).toBe(true);
    expect(split.map((l) => l.options[0]?.legIds[0]).sort()).toEqual([
      'A2',
      'A3',
    ]);
  });

  it('offers a refund or voucher when nothing arrives within 24 hours', () => {
    const farAway = leg('A9', 'LOS', 'ABV', '17T06:00', '17T07:15');
    const [line] = planPassengers(input([pax('X1')], { A9: 50 }, [farAway]));
    expect(line?.status).toBe('UNRESOLVED');
    expect(line?.options).toEqual([]);
    expect(line?.refundMinor).toBe(10_000);
    expect(line?.voucherMinor).toBe(12_000);
  });

  it('rebooks a broken connection after a delay, and leaves a connection that still works', () => {
    const delayed = leg('D1', 'PHC', 'LOS', '15T10:00', '15T11:05', {
      etd: z('15T14:00'),
      eta: z('15T15:05'),
    });
    const tight = leg('O1', 'LOS', 'DXB', '15T13:00', '15T21:00');
    const loose = leg('O2', 'LOS', 'ACC', '15T18:00', '15T19:10');
    const nextDxb = leg('O3', 'LOS', 'DXB', '15T22:00', '16T06:00');
    const segs = [
      pax('D1', {
        booking: 'miss',
        onward: { segmentId: 'm-on', legId: 'O1', fareMinor: 90_000 },
      }),
      pax('D1', {
        booking: 'make',
        onward: { segmentId: 'k-on', legId: 'O2', fareMinor: 20_000 },
      }),
    ];
    const lines = planPassengers({
      now: NOW,
      disrupted: [{ legId: 'D1', kind: 'DELAY' }],
      segments: segs,
      legs: new Map([delayed, tight, loose, nextDxb].map((l) => [l.id, l])),
      candidates: [tight, loose, nextDxb],
      seatsLeft: new Map([
        ['O1', 9],
        ['O2', 9],
        ['O3', 9],
      ]),
    });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      locator: 'MISSXX',
      segmentIds: ['m-on'],
      disruptedLegId: 'D1',
      refundMinor: 90_000,
    });
    expect(lines[0]?.options[0]?.legIds).toEqual(['O3']);
  });
});

describe('journeys', () => {
  it('goes via the hub with a legal connection, ranked by arrival', () => {
    const toHub = leg('H1', 'PHC', 'LOS', '15T08:00', '15T09:00');
    const tooTight = leg('H2', 'LOS', 'ABV', '15T09:20', '15T10:30');
    const ok = leg('H3', 'LOS', 'ABV', '15T10:00', '15T11:10');
    const direct = leg('H4', 'PHC', 'ABV', '15T12:00', '15T13:30');
    const journeys = findJourneys([toHub, tooTight, ok, direct], {
      origin: 'PHC',
      destination: 'ABV',
      earliest: NOW,
      latest: z('16T12:00'),
      arriveBy: null,
      exclude: new Set(),
    });
    expect(journeys.map((j) => j.legIds)).toEqual([['H1', 'H3'], ['H4']]);
    expect(journeys[0]?.via).toBe('LOS');
  });
});

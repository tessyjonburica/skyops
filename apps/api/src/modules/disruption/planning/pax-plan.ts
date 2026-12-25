import {
  MAX_ALTERNATIVES,
  PRIORITY_SSRS,
  REBOOKING_THRESHOLD_HOURS,
  voucherFor,
  type PaxLine,
  type RebookJourney,
} from '@skyops/domain';

/*
 * Passenger rebooking, pure so every rule is unit-tested (spec: "Passenger rebooking priority").
 *
 * Who needs a new flight:
 * - cancelled flight: everyone on it;
 * - diverted flight: everyone on it, onward from the alternate airport;
 * - delayed flight: passengers whose onward connection no longer works.
 *
 * Order: tight connection, special assistance, loyalty tier (Gold, then Silver), fare class
 * (premium first), booking time (earliest first). Candidates: flights on the same route, then via
 * the hub, ranked by arrival, leaving at most three hours before the original. Never oversell;
 * keep a booking's party together where possible; refund or voucher when nothing arrives within 24 hours of the original arrival.
 */

export const HUB = 'LOS';
/** Minimum connection time, as flight search uses. */
export const MIN_CONNECTION_MIN = 45;
const MAX_CONNECTION_MIN = 10 * 60;
/** A rebooking flight must leave at least this long from now (check-in closes an hour before). */
export const REBOOK_LEAD_MIN = 60;
/** A new flight may leave this much before the original, no more: people plan around the time. */
const MAX_EARLIER_MIN = 3 * 60;
const MIN = 60_000;
const THRESHOLD_MS = REBOOKING_THRESHOLD_HOURS * 3_600_000;

/** Flight data the planner needs (schedule's LegSummary has all of it). */
export interface PlanLeg {
  id: string;
  flightNo: string;
  origin: string;
  destination: string;
  std: Date;
  sta: Date;
  etd: Date | null;
  eta: Date | null;
  status: string;
}

export interface PlanSegment {
  segmentId: string;
  legId: string;
  fareCode: string;
  fareMinor: number;
  booking: {
    id: string;
    locator: string;
    createdAt: Date;
    currency: string;
  };
  passenger: {
    id: string;
    name: string;
    type: 'ADT' | 'CHD' | 'INF';
    loyaltyTier: 'NONE' | 'SILVER' | 'GOLD';
    ssrCodes: string[];
  };
  onward: { segmentId: string; legId: string; fareMinor: number } | null;
}

export interface DisruptedLeg {
  legId: string;
  kind: 'CANCEL' | 'DELAY' | 'DIVERT';
  divertTo?: string | null;
}

export interface PaxPlanInput {
  now: Date;
  disrupted: DisruptedLeg[];
  /** Passengers on the disrupted flights. */
  segments: PlanSegment[];
  /** Every flight referenced: disrupted, onward, and candidates. */
  legs: Map<string, PlanLeg>;
  /** Flights passengers could move to (any route), with seats still for sale. */
  candidates: PlanLeg[];
  seatsLeft: Map<string, number>;
}

const departure = (l: PlanLeg) => l.etd ?? l.std;
const arrival = (l: PlanLeg) => l.eta ?? l.sta;
/** The last arrival that still counts as a rebooking for any of these flights. */
export const latestArrival = (legs: Array<{ sta: Date }>): Date =>
  new Date(Math.max(...legs.map((l) => l.sta.getTime())) + THRESHOLD_MS);
const FARE_RANK: Record<string, number> = { Y: 0, M: 1, K: 2, Q: 3 };
const TIER_RANK = { GOLD: 0, SILVER: 1, NONE: 2 } as const;

/** One party (a booking's passengers with the same trip) that needs a new journey. */
interface Need {
  bookingId: string;
  locator: string;
  currency: string;
  createdAt: Date;
  /** Each passenger's segment on the disrupted flight, and the segments of theirs being replaced. */
  items: Array<{ seg: PlanSegment; replaced: string[]; paidMinor: number }>;
  fromLegIds: string[];
  origin: string;
  destination: string;
  earliest: Date;
  /** Must arrive by this to keep a later connection (null: no limit but the threshold). */
  arriveBy: Date | null;
  /** The latest arrival that still counts as a rebooking (original arrival + threshold). */
  latest: Date;
  tightConnection: boolean;
  /** A wider journey to try (replacing the onward flight too) when `arriveBy` can't be met. */
  fallback: Omit<Need, 'fallback'> | null;
}

/** Ways from `origin` to `destination`, leaving at or after `earliest`, best arrival first. */
export function findJourneys(
  candidates: PlanLeg[],
  q: {
    origin: string;
    destination: string;
    earliest: Date;
    latest: Date;
    arriveBy: Date | null;
    exclude: Set<string>;
  },
): RebookJourney[] {
  const ok = (l: PlanLeg) =>
    !q.exclude.has(l.id) &&
    l.status !== 'CANCELLED' &&
    departure(l) >= q.earliest;
  const fits = (arr: Date) =>
    arr <= q.latest && (!q.arriveBy || arr <= q.arriveBy);
  const out: RebookJourney[] = [];
  for (const l of candidates) {
    if (!ok(l) || l.origin !== q.origin) continue;
    if (l.destination === q.destination) {
      if (fits(arrival(l))) out.push(journey([l]));
      continue;
    }
    if (l.destination !== HUB) continue;
    for (const n of candidates) {
      if (!ok(n) || n.origin !== HUB || n.destination !== q.destination)
        continue;
      const wait = (departure(n).getTime() - arrival(l).getTime()) / MIN;
      if (wait < MIN_CONNECTION_MIN || wait > MAX_CONNECTION_MIN) continue;
      if (fits(arrival(n))) out.push(journey([l, n]));
    }
  }
  return out.sort(
    (a, b) =>
      Date.parse(a.arrival) - Date.parse(b.arrival) ||
      a.legIds.length - b.legIds.length ||
      Date.parse(a.flights[0]!.std) - Date.parse(b.flights[0]!.std),
  );
}

export function journey(legs: PlanLeg[]): RebookJourney {
  const last = legs[legs.length - 1]!;
  return {
    legIds: legs.map((l) => l.id),
    flights: legs.map((l) => ({
      legId: l.id,
      flightNo: l.flightNo,
      origin: l.origin,
      destination: l.destination,
      std: departure(l).toISOString(),
      sta: arrival(l).toISOString(),
    })),
    arrival: arrival(last).toISOString(),
    via: legs.length > 1 ? (legs[0]?.destination ?? null) : null,
  };
}

/** Why a passenger is where they are in the order. */
export function priorityReasons(
  s: Pick<PlanSegment, 'passenger' | 'fareCode'>,
  tightConnection: boolean,
): string[] {
  const out: string[] = [];
  if (tightConnection) out.push('Tight connection');
  for (const code of s.passenger.ssrCodes) {
    if ((PRIORITY_SSRS as readonly string[]).includes(code)) out.push(code);
  }
  if (s.passenger.loyaltyTier !== 'NONE') {
    out.push(s.passenger.loyaltyTier === 'GOLD' ? 'Gold' : 'Silver');
  }
  out.push(`${s.fareCode} fare`);
  return out;
}

/** Sort key for one party: the best of its passengers on each criterion, in spec order. */
function priorityKey(n: Need): number[] {
  const segs = n.items.map((i) => i.seg);
  const ssr = segs.some((s) =>
    s.passenger.ssrCodes.some((c) =>
      (PRIORITY_SSRS as readonly string[]).includes(c),
    ),
  );
  return [
    n.tightConnection ? 0 : 1,
    ssr ? 0 : 1,
    Math.min(...segs.map((s) => TIER_RANK[s.passenger.loyaltyTier])),
    Math.min(...segs.map((s) => FARE_RANK[s.fareCode] ?? 9)),
    n.createdAt.getTime(),
  ];
}

const compareKeys = (a: number[], b: number[]) => {
  for (let i = 0; i < a.length; i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
};

type Part = Omit<Need, 'fallback'>;

/** Works out who needs a new journey, grouped by booking. */
export function needsOf(input: PaxPlanInput): Need[] {
  const { now, legs } = input;
  const kinds = new Map(input.disrupted.map((d) => [d.legId, d]));
  const lead = new Date(now.getTime() + REBOOK_LEAD_MIN * MIN);
  const later = (a: Date, b: Date) => (a > b ? a : b);
  const groups = new Map<string, Need>();

  for (const s of input.segments) {
    const leg = legs.get(s.legId);
    const d = kinds.get(s.legId);
    if (!leg || !d) continue;
    const onwardLeg = s.onward ? legs.get(s.onward.legId) : undefined;
    const base = {
      bookingId: s.booking.id,
      locator: s.booking.locator,
      currency: s.booking.currency,
      createdAt: s.booking.createdAt,
    };
    let need: Part;
    let fallback: Part | null = null;

    if (d.kind === 'DELAY') {
      if (!s.onward || !onwardLeg) continue;
      const ready = new Date(arrival(leg).getTime() + MIN_CONNECTION_MIN * MIN);
      if (ready <= departure(onwardLeg)) continue;
      need = {
        ...base,
        items: [
          {
            seg: s,
            replaced: [s.onward.segmentId],
            paidMinor: s.onward.fareMinor,
          },
        ],
        fromLegIds: [onwardLeg.id],
        origin: onwardLeg.origin,
        destination: onwardLeg.destination,
        earliest: later(ready, lead),
        arriveBy: null,
        latest: new Date(onwardLeg.sta.getTime() + THRESHOLD_MS),
        tightConnection: true,
      };
    } else {
      const origin =
        d.kind === 'DIVERT' && d.divertTo ? d.divertTo : leg.origin;
      const earliest =
        d.kind === 'DIVERT'
          ? later(
              new Date(arrival(leg).getTime() + REBOOK_LEAD_MIN * MIN),
              lead,
            )
          : later(new Date(leg.std.getTime() - MAX_EARLIER_MIN * MIN), lead);
      const common = {
        ...base,
        origin,
        earliest,
        tightConnection: !!onwardLeg,
      };
      need = {
        ...common,
        items: [{ seg: s, replaced: [s.segmentId], paidMinor: s.fareMinor }],
        fromLegIds: [leg.id],
        destination: leg.destination,
        arriveBy: onwardLeg
          ? new Date(departure(onwardLeg).getTime() - MIN_CONNECTION_MIN * MIN)
          : null,
        latest: new Date(leg.sta.getTime() + THRESHOLD_MS),
      };
      if (onwardLeg && s.onward) {
        fallback = {
          ...common,
          items: [
            {
              seg: s,
              replaced: [s.segmentId, s.onward.segmentId],
              paidMinor: s.fareMinor + s.onward.fareMinor,
            },
          ],
          fromLegIds: [leg.id, onwardLeg.id],
          destination: onwardLeg.destination,
          arriveBy: null,
          latest: new Date(onwardLeg.sta.getTime() + THRESHOLD_MS),
        };
      }
    }
    const key = `${s.booking.id}|${need.fromLegIds.join(',')}|${need.origin}`;
    const g = groups.get(key);
    if (g) {
      g.items.push(...need.items);
      if (g.fallback && fallback) g.fallback.items.push(...fallback.items);
    } else {
      groups.set(key, { ...need, fallback });
    }
  }
  return [...groups.values()];
}

const seatedIn = (p: Part) =>
  new Set(
    p.items
      .filter((i) => i.seg.passenger.type !== 'INF')
      .map((i) => i.seg.passenger.id),
  ).size;

/**
 * The passenger part of a recovery plan: one line per party in priority order, each with the
 * proposed journey and up to three alternatives that also have room, or refund/voucher when
 * nothing arrives in time.
 */
export function planPassengers(input: PaxPlanInput): PaxLine[] {
  const needs = needsOf(input).sort((a, b) =>
    compareKeys(priorityKey(a), priorityKey(b)),
  );
  const left = new Map(input.seatsLeft);
  const exclude = new Set(input.disrupted.map((d) => d.legId));
  const lines: PaxLine[] = [];
  const room = (j: RebookJourney, n: number) =>
    j.legIds.every((id) => (left.get(id) ?? 0) >= n);
  const take = (j: RebookJourney, n: number) => {
    for (const id of j.legIds) left.set(id, (left.get(id) ?? 0) - n);
  };

  for (const [index, need] of needs.entries()) {
    const priority = index + 1;
    let part: Part = need;
    let journeys = findJourneys(input.candidates, { ...need, exclude });
    const fitsAll = (p: Part, js: RebookJourney[]) =>
      js.some((j) => room(j, seatedIn(p)));
    if (need.fallback && !fitsAll(need, journeys)) {
      const wider = findJourneys(input.candidates, {
        ...need.fallback,
        exclude,
      });
      if (fitsAll(need.fallback, wider) || journeys.length === 0) {
        part = need.fallback;
        journeys = wider;
      }
    }
    const seated = seatedIn(part);
    const together = journeys.filter((j) => room(j, seated));
    if (
      together.length > 0 ||
      journeys.length === 0 ||
      part.items.length === 1
    ) {
      lines.push(lineFor(part, priority, together, input, false));
      if (together[0]) take(together[0], seated);
      continue;
    }
    // Nobody can take the whole party together: split it, adults keeping their lap infants.
    const lapOf = (i: Part['items'][number]) =>
      i.seg.passenger.type === 'INF'
        ? (part.items.find((x) => x.seg.passenger.type === 'ADT')?.seg.passenger
            .id ?? i.seg.passenger.id)
        : i.seg.passenger.id;
    const byPerson = new Map<string, Part['items']>();
    for (const i of part.items) {
      byPerson.set(lapOf(i), [...(byPerson.get(lapOf(i)) ?? []), i]);
    }
    for (const items of byPerson.values()) {
      const piece: Part = { ...part, items };
      const n = seatedIn(piece);
      const fit = journeys.filter((j) => room(j, n));
      lines.push(lineFor(piece, priority, fit, input, true));
      if (fit[0]) take(fit[0], n);
    }
  }
  return lines;
}

function lineFor(
  part: Part,
  priority: number,
  options: RebookJourney[],
  input: PaxPlanInput,
  split: boolean,
): PaxLine {
  const fromLegs = part.fromLegIds
    .map((id) => input.legs.get(id))
    .filter((l): l is PlanLeg => !!l);
  const paid = part.items.reduce((s, i) => s + i.paidMinor, 0);
  const segs = part.items.map((i) => i.seg);
  const bestFare = segs
    .map((s) => s.fareCode)
    .sort((a, b) => (FARE_RANK[a] ?? 9) - (FARE_RANK[b] ?? 9))[0];
  const reasons = [
    ...new Set(segs.flatMap((s) => priorityReasons(s, part.tightConnection))),
  ].filter((r) => !r.endsWith(' fare') || r === `${bestFare} fare`);
  const people = new Map(
    segs.map((s) => [
      s.passenger.id,
      {
        passengerId: s.passenger.id,
        name: s.passenger.name,
        type: s.passenger.type,
      },
    ]),
  );
  const firstPerson = [...people.keys()][0] ?? '';
  return {
    id: `pax-${part.bookingId.slice(0, 8)}-${(part.fromLegIds[0] ?? '').slice(0, 8)}-${firstPerson.slice(0, 8)}`,
    kind: 'PAX',
    status: options.length > 0 ? 'PROPOSED' : 'UNRESOLVED',
    bookingId: part.bookingId,
    locator: part.locator,
    priority,
    reasons,
    passengers: [...people.values()],
    segmentIds: [...new Set(part.items.flatMap((i) => i.replaced))],
    disruptedLegId: segs[0]?.legId ?? '',
    from: journey(fromLegs),
    options: options.slice(0, MAX_ALTERNATIVES + 1),
    split,
    refundMinor: paid,
    voucherMinor: voucherFor(paid),
    currency: part.currency,
  };
}

export interface Party {
  adults: number;
  children: number;
  infants: number;
}

export interface SeatSelectionInput {
  /** Leg ids in travel order (one for direct, two for a connection). */
  legs: string[];
  party: Party;
  /** Where "Back to results" goes. */
  back?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const count = (v: string | null, fallback: number) => {
  const n = Number(v ?? fallback);
  return Number.isInteger(n) && n >= 0 && n <= 9 ? n : fallback;
};

/** Reads seat selection from the URL. The API validates the party again on hold. */
export function readSeatSelection(params: URLSearchParams): SeatSelectionInput | null {
  const legs = (params.get('legs') ?? '').split(',').filter((id) => UUID.test(id));
  if (legs.length === 0 || legs.length > 4) return null;
  const back = params.get('back') ?? undefined;
  return {
    legs,
    party: {
      adults: Math.max(1, count(params.get('adults'), 1)),
      children: count(params.get('children'), 0),
      infants: count(params.get('infants'), 0),
    },
    // Only same-site paths, never an absolute URL.
    back: back?.startsWith('/') && !back.startsWith('//') ? back : undefined,
  };
}

export function seatSelectionHref(input: SeatSelectionInput): string {
  const q = new URLSearchParams({
    legs: input.legs.join(','),
    adults: String(input.party.adults),
  });
  if (input.party.children) q.set('children', String(input.party.children));
  if (input.party.infants) q.set('infants', String(input.party.infants));
  if (input.back) q.set('back', input.back);
  return `/seats?${q.toString()}`;
}

export const seatsNeeded = (p: Party) => p.adults + p.children;

/** Mirrors the API's party rule, so the page can explain it before asking. */
export function partyProblem(p: Party): string | null {
  if (p.infants > p.adults)
    return 'Each infant sits on an adult’s lap: at most one infant per adult.';
  if (p.adults + p.children > 9) return 'At most 9 seated passengers per booking.';
  return null;
}

/** sessionStorage key of the seat hold covering a trip's legs (shared by seats and checkout). */
export const holdKey = (legs: string[]) => `skyops.hold.${legs.join(',')}`;

export function checkoutHref(input: SeatSelectionInput): string {
  return seatSelectionHref(input).replace('/seats?', '/checkout?');
}

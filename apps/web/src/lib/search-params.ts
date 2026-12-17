export interface SearchInput {
  from: string;
  to: string;
  date: string;
  returnDate?: string;
  pax: number;
}

const CODE = /^[A-Z]{3}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Reads a search from the URL. The API validates again; this only decides whether to search. */
export function readSearch(params: URLSearchParams): SearchInput | null {
  const from = params.get('from')?.toUpperCase() ?? '';
  const to = params.get('to')?.toUpperCase() ?? '';
  const date = params.get('date') ?? '';
  const returnDate = params.get('returnDate') ?? undefined;
  const pax = Number(params.get('pax') ?? '1');
  if (!CODE.test(from) || !CODE.test(to) || !DATE.test(date)) return null;
  return {
    from,
    to,
    date,
    returnDate: returnDate && DATE.test(returnDate) ? returnDate : undefined,
    pax: Number.isInteger(pax) && pax >= 1 && pax <= 9 ? pax : 1,
  };
}

export function searchHref(input: SearchInput): string {
  const q = new URLSearchParams({
    from: input.from,
    to: input.to,
    date: input.date,
    pax: String(input.pax),
  });
  if (input.returnDate) q.set('returnDate', input.returnDate);
  return `/search?${q.toString()}`;
}

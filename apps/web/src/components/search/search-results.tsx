'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { PlaneTakeoff, RotateCw, SearchX } from 'lucide-react';
import { cityOf } from '@/lib/airports';
import { API_URL } from '@/lib/api';
import type { FlightSearchResult, Itinerary, Journey } from '@/lib/api/types';
import { formatDay } from '@/lib/format';
import { readSearch, searchHref, type SearchInput } from '@/lib/search-params';
import { seatSelectionHref } from '@/lib/seat-params';
import { DateStrip } from './date-strip';
import { FlightCard, FlightCardSkeleton, type CardAction } from './flight-card';

type State =
  | { kind: 'loading'; slow: boolean }
  | { kind: 'error'; message: string }
  | { kind: 'done'; result: FlightSearchResult };

/** A response tagged with the request it answers, so a new search shows as loading at once. */
type Tagged = { key: string } & State;

function apiUrl(input: SearchInput): string {
  // Picking a flight doesn't change the search.
  const search = searchHref({ ...input, outbound: undefined });
  return `${API_URL}/api/v1${search.replace('/search', '/flights/search')}`;
}

function useFlightSearch(input: SearchInput | null) {
  const [tagged, setTagged] = useState<Tagged | null>(null);
  const [attempt, setAttempt] = useState(0);
  const url = input ? apiUrl(input) : null;
  const key = `${url ?? ''}#${attempt}`;

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    const setState = (s: State) => setTagged({ key, ...s });
    // Free hosting sleeps when idle; say so instead of spinning silently.
    const slow = setTimeout(() => setState({ kind: 'loading', slow: true }), 4000);
    fetch(url, { signal: controller.signal, cache: 'no-store' })
      .then(async (res) => {
        const body: unknown = await res.json().catch(() => null);
        if (!res.ok) {
          const detail = (body as { detail?: string; title?: string } | null) ?? null;
          throw new Error(detail?.detail ?? detail?.title ?? `Search failed (${res.status})`);
        }
        setState({ kind: 'done', result: body as FlightSearchResult });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          kind: 'error',
          message:
            error instanceof TypeError
              ? 'We could not reach SkyOps. It may still be starting up.'
              : error instanceof Error
                ? error.message
                : 'Something went wrong.',
        });
      })
      .finally(() => clearTimeout(slow));
    return () => {
      controller.abort();
      clearTimeout(slow);
    };
  }, [url, key]);

  const state: State = tagged && tagged.key === key ? tagged : { kind: 'loading', slow: false };
  return { state, retry: useCallback(() => setAttempt((n) => n + 1), []) };
}

const legIds = (it: Itinerary) => it.segments.map((s) => s.legId);

/** Time to turn round between landing and the flight back (the API's minimum connection). */
const MIN_TURN_MS = 45 * 60_000;

/** True when the way back leaves too soon after the outbound flight lands. */
function tooSoon(outbound: Itinerary, back: Itinerary): boolean {
  const lands = outbound.segments.at(-1)?.arrivalUtc;
  const leaves = back.segments[0]?.departureUtc;
  return !lands || !leaves || Date.parse(leaves) - Date.parse(lands) < MIN_TURN_MS;
}

function JourneySection({
  title,
  journey,
  pax,
  hrefFor,
  picked,
  actionFor,
}: {
  title: string;
  journey: Journey;
  pax: number;
  hrefFor: (date: string) => string;
  /** The flight already picked for this direction: only it is shown. */
  picked?: Itinerary;
  actionFor: (itinerary: Itinerary) => CardAction;
}) {
  const nextBest = journey.dateStrip.find(
    (d) => d.date !== journey.date && d.cheapestMinor !== null,
  );
  return (
    <section aria-labelledby={`${title}-heading`} className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={`${title}-heading`} className="text-xl font-semibold">
          {title}: {cityOf(journey.origin)} to {cityOf(journey.destination)}
        </h2>
        <p className="text-sm text-light-text/75">
          {formatDay(journey.date, { weekday: 'long', month: 'long' })} · {pax}{' '}
          {pax === 1 ? 'adult' : 'adults'}
        </p>
      </div>
      {!picked && (
        <DateStrip
          days={journey.dateStrip}
          selected={journey.date}
          hrefFor={hrefFor}
          label={`${title} dates`}
        />
      )}
      {journey.itineraries.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-brand-navy/20 bg-white p-8 text-center">
          <SearchX aria-hidden className="mx-auto size-8 text-light-text/40" />
          <p className="mt-3 font-medium">No flights on this date</p>
          <p className="mt-1 text-sm text-light-text/75">
            {nextBest
              ? `Try ${formatDay(nextBest.date, { weekday: 'long', month: 'long' })}, or pick another day above.`
              : 'Pick another day above. Flights are open for booking 30 days ahead.'}
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {(picked ? [picked] : journey.itineraries).map((it) => (
            <li key={it.id}>
              <FlightCard itinerary={it} pax={pax} action={actionFor(it)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function SearchResults() {
  const input = readSearch(useSearchParams());
  const { state, retry } = useFlightSearch(input);

  if (!input) {
    return (
      <div className="rounded-2xl border border-dashed border-brand-navy/20 bg-white p-10 text-center">
        <PlaneTakeoff aria-hidden className="mx-auto size-8 text-brand-sky" />
        <p className="mt-3 font-medium">Where to?</p>
        <p className="mt-1 text-sm text-light-text/75">
          Pick a route and a date. Lagos to Abuja, Accra or Dubai are good places to start.
        </p>
      </div>
    );
  }

  if (state.kind === 'loading') {
    return (
      <div className="space-y-3" aria-busy="true">
        <p role="status" className="text-sm text-light-text/75">
          {state.slow
            ? 'SkyOps is waking up. The first search can take up to a minute…'
            : 'Searching flights…'}
        </p>
        <FlightCardSkeleton />
        <FlightCardSkeleton />
        <FlightCardSkeleton />
      </div>
    );
  }

  if (state.kind === 'error') {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-status-cancelled/30 bg-white p-8 text-center"
      >
        <p className="font-medium text-status-cancelled">{state.message}</p>
        <button
          type="button"
          onClick={retry}
          className="mt-4 inline-flex items-center gap-2 rounded-xl border border-brand-navy/15 px-4 py-2 text-sm font-medium hover:bg-light-bg"
        >
          <RotateCw aria-hidden className="size-4" /> Try again
        </button>
      </div>
    );
  }

  const { result } = state;
  const seats = (legs: string[]) =>
    seatSelectionHref({
      legs,
      party: { adults: result.pax, children: 0, infants: 0 },
      back: searchHref(input),
    });
  // A return trip is one booking: pick the way out, then the way back, then seats on both.
  const picked = result.inbound
    ? result.outbound.itineraries.find(
        (it) => !it.soldOut && legIds(it).join() === input.outbound?.join(),
      )
    : undefined;
  const pickOutbound = (it: Itinerary): CardAction => {
    if (!result.inbound) return { kind: 'link', label: 'Select', href: seats(legIds(it)) };
    return picked
      ? {
          kind: 'link',
          label: 'Change',
          href: searchHref({ ...input, outbound: undefined }),
          quiet: true,
        }
      : { kind: 'link', label: 'Select', href: searchHref({ ...input, outbound: legIds(it) }) };
  };
  const pickReturn = (it: Itinerary): CardAction => {
    if (!picked) return { kind: 'note', text: 'Select your outbound flight first' };
    if (tooSoon(picked, it)) return { kind: 'note', text: 'Leaves too soon after you land' };
    return { kind: 'link', label: 'Select', href: seats([...legIds(picked), ...legIds(it)]) };
  };
  return (
    <div className="space-y-10">
      <JourneySection
        title="Outbound"
        journey={result.outbound}
        pax={result.pax}
        picked={picked}
        actionFor={pickOutbound}
        hrefFor={(date) =>
          searchHref({
            ...input,
            date,
            outbound: undefined,
            returnDate: input.returnDate && input.returnDate < date ? date : input.returnDate,
          })
        }
      />
      {result.inbound && (
        <JourneySection
          title="Return"
          journey={result.inbound}
          pax={result.pax}
          actionFor={pickReturn}
          hrefFor={(date) =>
            searchHref({ ...input, returnDate: date < input.date ? input.date : date })
          }
        />
      )}
    </div>
  );
}

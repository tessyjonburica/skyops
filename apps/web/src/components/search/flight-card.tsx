import { Ban, Briefcase, CircleCheck, CircleX, Plane, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import type { Itinerary } from '@/lib/api/types';
import { seatSelectionHref } from '@/lib/seat-params';
import { formatDuration, formatMoney } from '@/lib/format';

const LOW_SEATS = 9;

function Stops({ itinerary }: { itinerary: Itinerary }) {
  if (itinerary.stops === 0) return <span className="font-medium text-status-ontime">Direct</span>;
  const via = itinerary.segments
    .slice(0, -1)
    .map((s) => s.destination)
    .join(', ');
  return (
    <span className="font-medium text-brand-sunrise">
      {itinerary.stops} stop · {via}
    </span>
  );
}

function FareRules({ itinerary }: { itinerary: Itinerary }) {
  const fare = itinerary.fare;
  if (!fare) return null;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-light-text/70">
      <li className="inline-flex items-center gap-1">
        {fare.refundable ? (
          <CircleCheck aria-hidden className="size-3.5 text-status-ontime" />
        ) : (
          <CircleX aria-hidden className="size-3.5 text-light-text/50" />
        )}
        {fare.refundable ? 'Refundable' : 'Non-refundable'}
      </li>
      <li className="inline-flex items-center gap-1">
        <Briefcase aria-hidden className="size-3.5" />
        {fare.baggageKg} kg bag
      </li>
      <li>
        {fare.changeFeeMinor === 0
          ? 'Free changes'
          : `Change fee ${formatMoney(fare.changeFeeMinor)}`}
      </li>
    </ul>
  );
}

/** One itinerary as a big, scannable card: times first, then route, then price. */
export function FlightCard({
  itinerary,
  pax,
  back,
}: {
  itinerary: Itinerary;
  pax: number;
  /** The search this card came from, for "Back to results". */
  back: string;
}) {
  const first = itinerary.segments[0];
  const last = itinerary.segments[itinerary.segments.length - 1];
  if (!first || !last) return null;

  return (
    <article
      className={`grid gap-4 rounded-2xl border bg-white p-5 shadow-sm sm:grid-cols-[1fr_auto] sm:items-center sm:p-6 ${
        itinerary.soldOut ? 'border-brand-navy/5 opacity-70' : 'border-brand-navy/10'
      }`}
      aria-label={`${first.origin} ${first.departureLocal} to ${last.destination} ${last.arrivalLocal}`}
    >
      <div>
        <div className="flex items-center gap-4">
          <div>
            <p className="tabular text-3xl font-semibold tracking-tight">{first.departureLocal}</p>
            <p className="tabular text-sm text-light-text/60">{first.origin}</p>
          </div>
          <div className="flex min-w-24 flex-1 flex-col items-center text-xs text-light-text/60">
            <span>{formatDuration(itinerary.durationMinutes)}</span>
            <span className="relative my-1 block h-px w-full bg-brand-navy/15">
              <Plane
                aria-hidden
                className="absolute -top-2 right-0 size-4 rotate-45 text-brand-sky"
              />
            </span>
            <Stops itinerary={itinerary} />
          </div>
          <div className="text-right">
            <p className="tabular text-3xl font-semibold tracking-tight">
              {last.arrivalLocal}
              {itinerary.arrivalDayOffset > 0 && (
                <sup
                  className="ml-0.5 text-sm font-semibold text-brand-sunrise"
                  title={`Arrives ${last.arrivalDate}, local time`}
                >
                  +{itinerary.arrivalDayOffset}
                </sup>
              )}
            </p>
            <p className="tabular text-sm text-light-text/60">{last.destination}</p>
          </div>
        </div>
        <p className="tabular mt-3 text-xs text-light-text/60">
          {itinerary.segments.map((s) => `${s.flightNo} ${s.origin}–${s.destination}`).join(' · ')}
          <span className="font-sans"> · local times</span>
        </p>
        <div className="mt-2">
          <FareRules itinerary={itinerary} />
        </div>
      </div>

      <div className="flex items-end justify-between gap-4 border-t border-brand-navy/10 pt-4 sm:flex-col sm:items-end sm:border-t-0 sm:border-l sm:pt-0 sm:pl-6">
        {itinerary.fare ? (
          <>
            <div className="sm:text-right">
              <p className="text-xs text-light-text/60">from</p>
              <p className="text-2xl font-semibold text-brand-navy">
                {formatMoney(itinerary.fare.perPassengerMinor, itinerary.fare.currency)}
              </p>
              <p className="text-xs text-light-text/60">
                per adult
                {pax > 1 &&
                  ` · ${formatMoney(itinerary.fare.totalMinor, itinerary.fare.currency)} total`}
              </p>
              {itinerary.seatsLeft <= LOW_SEATS && (
                <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-status-delayed">
                  <TriangleAlert aria-hidden className="size-3.5" />
                  {itinerary.seatsLeft} {itinerary.seatsLeft === 1 ? 'seat' : 'seats'} left at this
                  fare
                </p>
              )}
            </div>
            <Link
              href={seatSelectionHref({
                legs: itinerary.segments.map((seg) => seg.legId),
                party: { adults: pax, children: 0, infants: 0 },
                back,
              })}
              className="rounded-xl bg-brand-sky px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-sky/90"
            >
              Select
            </Link>
          </>
        ) : (
          <p className="inline-flex items-center gap-1.5 rounded-full border border-status-cancelled/40 bg-status-cancelled/10 px-3 py-1 text-sm font-medium text-status-cancelled">
            <Ban aria-hidden className="size-4" /> Sold out
          </p>
        )}
      </div>
    </article>
  );
}

export function FlightCardSkeleton() {
  return (
    <div
      aria-hidden
      className="h-40 animate-pulse rounded-2xl border border-brand-navy/10 bg-white p-6"
    >
      <div className="h-8 w-2/3 rounded bg-light-bg" />
      <div className="mt-4 h-4 w-1/3 rounded bg-light-bg" />
      <div className="mt-6 h-4 w-1/2 rounded bg-light-bg" />
    </div>
  );
}

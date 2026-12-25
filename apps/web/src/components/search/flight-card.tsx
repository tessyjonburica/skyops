import { Ban, Plane, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { FareRulesList } from '@/components/fare-rules-list';
import type { Itinerary } from '@/lib/api/types';
import { cityOf } from '@/lib/airports';
import { formatDuration, formatMoney } from '@/lib/format';

const LOW_SEATS = 9;

function Stops({ itinerary }: { itinerary: Itinerary }) {
  if (itinerary.stops === 0) return <span className="font-medium text-light-text">Direct</span>;
  const via = itinerary.segments
    .slice(0, -1)
    .map((s) => s.destination)
    .join(', ');
  return (
    <span className="font-medium text-light-text">
      {itinerary.stops} stop · {via}
    </span>
  );
}

function FareRules({ itinerary }: { itinerary: Itinerary }) {
  return itinerary.fare ? <FareRulesList rules={itinerary.fare} /> : null;
}

/** What the card offers: a link, or why this flight can't be picked now. */
export type CardAction =
  { kind: 'link'; label: string; href: string; quiet?: boolean } | { kind: 'note'; text: string };

/** One itinerary as a big, scannable card: times first, then route, then price. */
export function FlightCard({
  itinerary,
  pax,
  action,
}: {
  itinerary: Itinerary;
  pax: number;
  action: CardAction;
}) {
  const first = itinerary.segments[0];
  const last = itinerary.segments[itinerary.segments.length - 1];
  if (!first || !last) return null;

  return (
    <article
      className={`grid gap-4 rounded-2xl border bg-white p-5 sm:grid-cols-[1fr_13rem] sm:items-center sm:p-6 ${
        itinerary.soldOut ? 'border-brand-navy/5 opacity-70' : 'border-brand-navy/10'
      }`}
      aria-label={`${first.origin} ${first.departureLocal} to ${last.destination} ${last.arrivalLocal}`}
    >
      <div>
        <div className="flex max-w-xl items-center gap-5">
          <div>
            <p className="figure text-3xl">{first.departureLocal}</p>
            <p className="text-sm text-light-text/75">{cityOf(first.origin)}</p>
          </div>
          <div className="flex min-w-24 flex-1 flex-col items-center text-xs text-light-text/75">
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
            <p className="figure text-3xl">
              {last.arrivalLocal}
              {itinerary.arrivalDayOffset > 0 && (
                <sup
                  className="ml-0.5 text-sm font-semibold text-brand-sky"
                  title={`Arrives ${last.arrivalDate}, local time`}
                >
                  +{itinerary.arrivalDayOffset}
                </sup>
              )}
            </p>
            <p className="text-sm text-light-text/75">{cityOf(last.destination)}</p>
          </div>
        </div>
        <p className="tabular mt-3 text-xs text-light-text/75">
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
              <p className="text-xs text-light-text/75">from</p>
              <p className="figure text-2xl">
                {formatMoney(itinerary.fare.perPassengerMinor, itinerary.fare.currency)}
              </p>
              <p className="text-xs text-light-text/75">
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
            {action.kind === 'link' ? (
              <Link
                data-tour={action.quiet ? undefined : 'select-flight'}
                href={action.href}
                className={
                  action.quiet
                    ? 'rounded-xl px-4 py-2 text-sm font-medium ring-1 ring-brand-navy/20 hover:bg-light-bg'
                    : 'btn btn-primary'
                }
              >
                {action.label}
              </Link>
            ) : (
              <p className="text-sm text-light-text/75 sm:text-right">{action.text}</p>
            )}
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

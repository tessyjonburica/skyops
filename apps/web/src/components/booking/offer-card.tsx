'use client';

import { useCallback, useEffect, useState } from 'react';
import { CircleCheck, Plane, TriangleAlert } from 'lucide-react';
import { localDate, localTime } from '@skyops/domain';
import { timeZoneOf } from '@/lib/airports';
import type { BookingView, RebookingOffer, RebookJourney } from '@/lib/api/types';
import { problemMessage, recallBooking } from '@/lib/booking-access';
import { formatDay, formatMoney } from '@/lib/format';
import { authFetch } from '@/lib/session';

type Choice = RebookingOffer['defaultChoice'] | 'ALTERNATIVE' | 'VOUCHER';
type Picked = { choice: Choice; alternative?: number };

const CHOICE_TEXT: Record<Choice, string> = {
  ACCEPT_PROPOSED: 'You kept the new flight we booked.',
  ALTERNATIVE: 'You picked another flight.',
  REFUND: 'You chose a refund.',
  VOUCHER: 'You chose a travel voucher.',
};

/**
 * Rebooking offers after a disruption: the flight we moved the passenger to, up to three others,
 * or a refund or voucher. Free, whatever they pick; no answer by the deadline keeps the new flight.
 */
export function OfferCards({ booking, onDone }: { booking: BookingView; onDone: () => void }) {
  const [offers, setOffers] = useState<RebookingOffer[]>([]);
  const [tick, setTick] = useState(0);
  const lastName = recallBooking(booking.locator) ?? booking.contactLastName;
  const base = `/api/v1/bookings/${booking.locator}/offers`;

  useEffect(() => {
    let live = true;
    authFetch(`${base}?lastName=${encodeURIComponent(lastName)}`, { cache: 'no-store' })
      .then(async (res) => (res.ok ? ((await res.json()) as RebookingOffer[]) : []))
      .then((o) => live && setOffers(o))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [base, lastName, tick, booking.status]);

  const reload = useCallback(() => {
    setTick((t) => t + 1);
    onDone();
  }, [onDone]);

  if (offers.length === 0) return null;
  return (
    <div className="mt-6 space-y-3">
      {offers.map((o) => (
        <OfferCard key={o.id} offer={o} base={base} lastName={lastName} onDone={reload} />
      ))}
    </div>
  );
}

function OfferCard({
  offer,
  base,
  lastName,
  onDone,
}: {
  offer: RebookingOffer;
  base: string;
  lastName: string;
  onDone: () => void;
}) {
  const [picked, setPicked] = useState<Picked>(
    offer.proposed ? { choice: 'ACCEPT_PROPOSED' } : { choice: 'REFUND' },
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const money = (minor: number) => formatMoney(minor, offer.currency);
  const names = offer.passengers.map((p) => p.name).join(', ');

  if (offer.choice) {
    return (
      <section className="rounded-xl bg-light-bg p-4 text-sm">
        <p className="flex items-center gap-2 font-medium">
          <CircleCheck aria-hidden className="size-4 text-status-ontime" />
          {CHOICE_TEXT[offer.choice]}
        </p>
        {offer.chosen && (
          <p className="mt-1">
            <Journey journey={offer.chosen} />
          </p>
        )}
        <p className="mt-1 text-light-text/70">{names}</p>
      </section>
    );
  }

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch(`${base}/${offer.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lastName, ...picked }),
      });
      if (!res.ok) setError(await problemMessage(res, 'That did not work'));
      else onDone();
    } catch {
      setError('We could not reach SkyOps. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  };

  const deadline = new Date(offer.deadline);
  const option = (key: string, p: Picked, label: React.ReactNode) => (
    <li key={key}>
      <label className="flex cursor-pointer items-start gap-3 rounded-xl p-3 ring-1 ring-brand-navy/15 has-[:checked]:ring-2 has-[:checked]:ring-brand-sky">
        <input
          type="radio"
          name={`offer-${offer.id}`}
          checked={picked.choice === p.choice && picked.alternative === p.alternative}
          onChange={() => setPicked(p)}
          className="mt-1 accent-brand-sky"
        />
        <span>{label}</span>
      </label>
    </li>
  );

  return (
    <section
      data-tour="offer"
      aria-label="Your flight was disrupted"
      className="rounded-xl p-4 text-sm ring-1 ring-status-delayed/50"
    >
      <h3 className="flex items-center gap-2 font-semibold">
        <TriangleAlert aria-hidden className="size-4 text-status-delayed" />
        Your flight was disrupted
      </h3>
      <p className="mt-1">{offer.reason}</p>
      <p className="mt-1 text-light-text/70">
        For {names}. Was <Journey journey={offer.from} />.
      </p>
      <fieldset className="mt-3">
        <legend className="font-medium">Choose what suits you. It costs nothing.</legend>
        <ul className="mt-2 space-y-2">
          {offer.proposed &&
            option(
              'keep',
              { choice: 'ACCEPT_PROPOSED' },
              <>
                <strong>Keep the new flight we booked</strong>
                <br />
                <Journey journey={offer.proposed} />
              </>,
            )}
          {offer.alternatives.map((a, i) =>
            option(
              `alt-${i}`,
              { choice: 'ALTERNATIVE', alternative: i },
              <>
                Fly instead on <Journey journey={a} />
              </>,
            ),
          )}
          {option(
            'refund',
            { choice: 'REFUND' },
            <>Refund {money(offer.refundMinor)} to your card</>,
          )}
          {option(
            'voucher',
            { choice: 'VOUCHER' },
            <>Travel voucher worth {money(offer.voucherMinor)} (20% more than a refund)</>,
          )}
        </ul>
      </fieldset>
      <p className="mt-3 text-light-text/70">
        Answer by {formatDay(localDate(deadline, 'Africa/Lagos'))}{' '}
        {localTime(deadline, 'Africa/Lagos')} Lagos time. If you don&apos;t,{' '}
        {offer.defaultChoice === 'ACCEPT_PROPOSED'
          ? 'you keep the new flight.'
          : 'we refund you in full.'}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-status-cancelled">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => void submit()}
        className="mt-3 inline-flex items-center gap-2 rounded-xl bg-brand-sky px-4 py-2 font-semibold text-white disabled:opacity-50"
      >
        <Plane aria-hidden className="size-4" />
        {busy ? 'Saving…' : 'Confirm my choice'}
      </button>
    </section>
  );
}

function Journey({ journey }: { journey: RebookJourney }) {
  return (
    <span className="tabular">
      {journey.flights
        .map((f) => {
          const tz = timeZoneOf(f.origin);
          return `${f.flightNo} ${f.origin}–${f.destination}, ${formatDay(localDate(new Date(f.std), tz))} ${localTime(new Date(f.std), tz)}`;
        })
        .join(' then ')}
    </span>
  );
}

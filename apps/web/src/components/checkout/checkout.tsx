'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Baby, Briefcase, CircleAlert, CircleCheck, CircleX, Lock } from 'lucide-react';
import { cityOf } from '@/lib/airports';
import { API_URL } from '@/lib/api';
import type { BookingQuote, BookingView } from '@/lib/api/types';
import { problemMessage, rememberBooking } from '@/lib/booking-access';
import { formatMoney } from '@/lib/format';
import { holdKey, readSeatSelection, seatSelectionHref, type Party } from '@/lib/seat-params';
import { authFetch, useSession } from '@/lib/session';

type PaxType = 'ADT' | 'CHD' | 'INF';
interface PaxForm {
  type: PaxType;
  firstName: string;
  lastName: string;
  infantOf?: number;
}

const LABEL: Record<PaxType, string> = {
  ADT: 'Adult',
  CHD: 'Child (2–11)',
  INF: 'Infant (under 2)',
};

function initialPassengers(party: Party): PaxForm[] {
  const list: PaxForm[] = [];
  for (let i = 0; i < party.adults; i++) list.push({ type: 'ADT', firstName: '', lastName: '' });
  for (let i = 0; i < party.children; i++) list.push({ type: 'CHD', firstName: '', lastName: '' });
  for (let i = 0; i < party.infants; i++)
    list.push({ type: 'INF', firstName: '', lastName: '', infantOf: i });
  return list;
}

type QuoteState =
  { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'done'; quote: BookingQuote };

export function Checkout() {
  const params = useSearchParams();
  const input = useMemo(() => readSeatSelection(new URLSearchParams(params.toString())), [params]);
  if (!input) {
    return (
      <Problem title="Nothing to check out">
        Pick a flight from{' '}
        <Link className="underline" href="/search">
          search
        </Link>{' '}
        first.
      </Problem>
    );
  }
  return <CheckoutFor legs={input.legs} party={input.party} back={seatSelectionHref(input)} />;
}

function CheckoutFor({ legs, party, back }: { legs: string[]; party: Party; back: string }) {
  const router = useRouter();
  const session = useSession();
  const [quote, setQuote] = useState<QuoteState>({ kind: 'loading' });
  const [passengers, setPassengers] = useState<PaxForm[]>(() => initialPassengers(party));
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const holdId =
    typeof window === 'undefined' ? null : window.sessionStorage.getItem(holdKey(legs));
  const contactEmail = email || session?.user.email || '';

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${API_URL}/api/v1/bookings/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ legIds: legs, party }),
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(await problemMessage(res, 'Could not price the trip'));
        setQuote({ kind: 'done', quote: (await res.json()) as BookingQuote });
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted)
          setQuote({
            kind: 'error',
            message: e instanceof Error ? e.message : 'Something went wrong.',
          });
      });
    return () => controller.abort();
  }, [legs, party]);

  const update = (i: number, patch: Partial<PaxForm>) =>
    setPassengers((list) => list.map((p, j) => (j === i ? { ...p, ...patch } : p)));

  const submit = async () => {
    if (quote.kind !== 'done' || !holdId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch('/api/v1/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          legIds: legs,
          holdId,
          contact: { email: contactEmail },
          passengers: passengers.map((p) => ({
            type: p.type,
            firstName: p.firstName,
            lastName: p.lastName,
            ...(p.type === 'INF' && { infantOf: p.infantOf }),
          })),
          quotedTotalMinor: quote.quote.totalMinor,
        }),
      });
      if (!res.ok) throw new Error(await problemMessage(res, 'Booking failed'));
      const booking = (await res.json()) as BookingView;
      rememberBooking(booking.locator, booking.contactLastName);
      window.sessionStorage.removeItem(holdKey(legs));
      router.push(`/booking/${booking.locator}`);
    } catch (e) {
      setError(
        e instanceof TypeError
          ? 'We could not reach SkyOps. Try again.'
          : e instanceof Error
            ? e.message
            : 'Booking failed.',
      );
      setBusy(false);
    }
  };

  const adults = passengers.map((p, i) => ({ p, i })).filter(({ p }) => p.type === 'ADT');

  return (
    <form
      className="grid gap-6 lg:grid-cols-[1fr_20rem]"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="space-y-6">
        {!holdId && (
          <Problem title="Your seats are not held">
            Go back and{' '}
            <Link className="underline" href={back}>
              pick your seats
            </Link>{' '}
            first.
          </Problem>
        )}
        <section className="rounded-2xl bg-white p-6 shadow-lg ring-1 ring-brand-navy/10">
          <h2 className="text-lg font-semibold">Passengers</h2>
          <p className="mt-1 text-sm text-light-text/70">Names exactly as on the passport or ID.</p>
          <ol className="mt-4 space-y-5">
            {passengers.map((p, i) => (
              <li key={i} className="grid gap-3 sm:grid-cols-2">
                <p className="text-sm font-medium sm:col-span-2">
                  {p.type === 'INF' && <Baby aria-hidden className="mr-1 inline size-4" />}
                  Passenger {i + 1} · {LABEL[p.type]}
                </p>
                <Field
                  label="First name"
                  value={p.firstName}
                  autoComplete={i === 0 ? 'given-name' : 'off'}
                  onChange={(v) => update(i, { firstName: v })}
                />
                <Field
                  label="Last name"
                  value={p.lastName}
                  autoComplete={i === 0 ? 'family-name' : 'off'}
                  onChange={(v) => update(i, { lastName: v })}
                />
                {p.type === 'INF' && (
                  <label className="block text-sm sm:col-span-2">
                    <span className="font-medium">Sits on the lap of</span>
                    <select
                      value={p.infantOf}
                      onChange={(e) => update(i, { infantOf: Number(e.target.value) })}
                      className="mt-1 w-full rounded-lg border border-brand-navy/20 bg-white px-3 py-2"
                    >
                      {adults.map(({ p: a, i: ai }) => (
                        <option key={ai} value={ai}>
                          {a.firstName || a.lastName
                            ? `${a.firstName} ${a.lastName}`.trim()
                            : `Passenger ${ai + 1}`}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </li>
            ))}
          </ol>
        </section>

        <section className="rounded-2xl bg-white p-6 shadow-lg ring-1 ring-brand-navy/10">
          <h2 className="text-lg font-semibold">Contact</h2>
          <p className="mt-1 text-sm text-light-text/70">
            We send the booking reference here. No account needed.
          </p>
          <div className="mt-4 max-w-md">
            <Field
              label="Email"
              type="email"
              autoComplete="email"
              value={contactEmail}
              onChange={setEmail}
            />
          </div>
        </section>
      </div>

      <aside className="space-y-4">
        <section className="rounded-2xl bg-white p-6 shadow-lg ring-1 ring-brand-navy/10 lg:sticky lg:top-6">
          <h2 className="text-lg font-semibold">Your trip</h2>
          {quote.kind === 'loading' && (
            <div className="mt-4 h-24 animate-pulse rounded bg-light-bg" />
          )}
          {quote.kind === 'error' && (
            <Problem title="Could not price the trip">{quote.message}</Problem>
          )}
          {quote.kind === 'done' && <Summary quote={quote.quote} />}
          {error && <Problem title="Not booked">{error}</Problem>}
          <button
            type="submit"
            disabled={busy || quote.kind !== 'done' || !holdId}
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-sky px-5 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Lock aria-hidden className="size-4" />
            {busy ? 'Booking…' : 'Book and continue to payment'}
          </button>
          <p className="mt-2 text-xs text-light-text/60">
            Your booking is held for 30 minutes while you pay.
          </p>
        </section>
        <Link
          href={back}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-sky hover:underline"
        >
          <ArrowLeft aria-hidden className="size-4" /> Change seats
        </Link>
      </aside>
    </form>
  );
}

function Summary({ quote }: { quote: BookingQuote }) {
  const seated = quote.party.adults + quote.party.children;
  return (
    <div className="mt-4 space-y-4 text-sm">
      {quote.legs.map((leg) => (
        <div key={leg.legId} className="border-b border-brand-navy/10 pb-3">
          <p className="font-medium">
            {cityOf(leg.origin)} → {cityOf(leg.destination)}
          </p>
          <p className="tabular text-xs text-light-text/60">
            {leg.flightNo} · class {leg.rules.fareClass}
          </p>
          <ul className="mt-2 space-y-1 text-xs text-light-text/70">
            <li className="inline-flex items-center gap-1">
              {leg.rules.refundable ? (
                <CircleCheck aria-hidden className="size-3.5 text-status-ontime" />
              ) : (
                <CircleX aria-hidden className="size-3.5 text-light-text/50" />
              )}
              {leg.rules.refundable ? 'Refundable' : 'Non-refundable'}
            </li>
            <li className="flex items-center gap-1">
              <Briefcase aria-hidden className="size-3.5" /> {leg.rules.baggageKg} kg bag
            </li>
            <li>
              {leg.rules.changeFeeMinor === 0
                ? 'Free changes'
                : `Change fee ${formatMoney(leg.rules.changeFeeMinor, quote.currency)}`}
            </li>
          </ul>
          <p className="mt-2 flex justify-between">
            <span>
              {seated} × {formatMoney(leg.adultFareMinor, quote.currency)}
            </span>
            {quote.party.infants > 0 && (
              <span className="text-light-text/60">
                + {quote.party.infants} infant × {formatMoney(leg.infantFareMinor, quote.currency)}
              </span>
            )}
          </p>
        </div>
      ))}
      <p className="flex items-baseline justify-between text-base font-semibold">
        <span>Total</span>
        <span>{formatMoney(quote.totalMinor, quote.currency)}</span>
      </p>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = 'text',
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  autoComplete?: string;
}) {
  return (
    <label className="block text-sm">
      <span className="font-medium">{label}</span>
      <input
        type={type}
        required
        maxLength={60}
        autoComplete={autoComplete}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-lg border border-brand-navy/20 px-3 py-2"
      />
    </label>
  );
}

export function Problem({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div
      role="alert"
      className="mt-4 flex gap-2 rounded-xl border border-status-cancelled/40 bg-status-cancelled/10 p-3 text-sm"
    >
      <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-status-cancelled" />
      <div>
        <p className="font-medium">{title}</p>
        <p className="text-light-text/80">{children}</p>
      </div>
    </div>
  );
}

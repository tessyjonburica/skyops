'use client';

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeftRight,
  CalendarDays,
  PlaneLanding,
  PlaneTakeoff,
  Search,
  Users,
} from 'lucide-react';
import { AIRPORTS } from '@/lib/airports';
import { API_URL } from '@/lib/api';
import { readSearch, searchHref } from '@/lib/search-params';

const field =
  'w-full rounded-xl border border-brand-navy/15 bg-white px-3 py-2.5 text-base text-light-text outline-none transition focus:border-brand-sky focus:ring-2 focus:ring-brand-sky/30';
const label =
  'mb-1.5 flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-light-text/60';

/** YYYY-MM-DD at the hub (Lagos); en-CA formats dates that way. */
const hubDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' });

/** Today's date from the API's clock, so sim mode (a fixed demo day) and live mode both work. */
function useApiToday(): string | null {
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`${API_URL}/api/v1/clock`, { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<{ now: string }>) : null))
      .then((body) => {
        if (!cancelled && body) setToday(hubDate.format(new Date(body.now)));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return today;
}

export function SearchForm() {
  const router = useRouter();
  const current = readSearch(useSearchParams());
  const today = useApiToday();

  const [tripType, setTripType] = useState<'oneway' | 'return'>(
    current?.returnDate ? 'return' : 'oneway',
  );
  const [from, setFrom] = useState(current?.from ?? 'LOS');
  const [to, setTo] = useState(current?.to ?? 'ABV');
  const [chosenDate, setDate] = useState(current?.date ?? '');
  // Until the person picks a date, default to the API's today.
  const date = chosenDate || today || '';
  const [returnDate, setReturnDate] = useState(current?.returnDate ?? '');
  const [pax, setPax] = useState(current?.pax ?? 1);

  const sameAirport = from === to;
  const returnBeforeDeparture = tripType === 'return' && !!returnDate && returnDate < date;
  const canSearch =
    !sameAirport && !!date && !returnBeforeDeparture && (tripType === 'oneway' || !!returnDate);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSearch) return;
    router.push(
      searchHref({
        from,
        to,
        date,
        pax,
        returnDate: tripType === 'return' ? returnDate : undefined,
      }),
    );
  }

  return (
    <form
      onSubmit={submit}
      className="rounded-2xl bg-white p-4 shadow-lg ring-1 ring-brand-navy/10 sm:p-6"
    >
      <div
        role="radiogroup"
        aria-label="Trip type"
        className="mb-4 inline-flex rounded-full bg-light-bg p-1 text-sm"
      >
        {(
          [
            ['oneway', 'One way'],
            ['return', 'Return'],
          ] as const
        ).map(([value, text]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={tripType === value}
            onClick={() => setTripType(value)}
            className={`rounded-full px-4 py-1.5 font-medium transition ${
              tripType === value
                ? 'bg-brand-navy text-white'
                : 'text-light-text/70 hover:text-light-text'
            }`}
          >
            {text}
          </button>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-[1.4fr_auto_1.4fr_1fr_1fr_0.9fr]">
        <div>
          <label htmlFor="from" className={label}>
            <PlaneTakeoff aria-hidden className="size-3.5" /> From
          </label>
          <select
            id="from"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className={field}
          >
            {AIRPORTS.map((a) => (
              <option key={a.iata} value={a.iata}>
                {a.city} ({a.iata})
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => {
            setFrom(to);
            setTo(from);
          }}
          aria-label="Swap origin and destination"
          className="self-end justify-self-center rounded-full border border-brand-navy/15 p-2.5 text-brand-sky transition hover:bg-light-bg"
        >
          <ArrowLeftRight aria-hidden className="size-4" />
        </button>

        <div>
          <label htmlFor="to" className={label}>
            <PlaneLanding aria-hidden className="size-3.5" /> To
          </label>
          <select id="to" value={to} onChange={(e) => setTo(e.target.value)} className={field}>
            {AIRPORTS.map((a) => (
              <option key={a.iata} value={a.iata}>
                {a.city} ({a.iata})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="date" className={label}>
            <CalendarDays aria-hidden className="size-3.5" /> Depart
          </label>
          <input
            id="date"
            type="date"
            required
            min={today ?? undefined}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={field}
          />
        </div>

        <div>
          <label htmlFor="returnDate" className={label}>
            <CalendarDays aria-hidden className="size-3.5" /> Return
          </label>
          <input
            id="returnDate"
            type="date"
            disabled={tripType === 'oneway'}
            required={tripType === 'return'}
            min={date || today || undefined}
            value={tripType === 'return' ? returnDate : ''}
            onChange={(e) => setReturnDate(e.target.value)}
            className={`${field} disabled:cursor-not-allowed disabled:bg-light-bg disabled:text-light-text/40`}
          />
        </div>

        <div>
          <label htmlFor="pax" className={label}>
            <Users aria-hidden className="size-3.5" /> Passengers
          </label>
          <select
            id="pax"
            value={pax}
            onChange={(e) => setPax(Number(e.target.value))}
            className={field}
          >
            {Array.from({ length: 9 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? 'adult' : 'adults'}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="mt-4 flex flex-col-reverse items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p role="status" className="text-sm text-status-cancelled">
          {sameAirport
            ? 'Origin and destination must be different.'
            : returnBeforeDeparture
              ? 'Return must be on or after the departure date.'
              : ''}
        </p>
        <button
          type="submit"
          disabled={!canSearch}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-brand-sky px-6 py-3 font-semibold text-white shadow-sm transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Search aria-hidden className="size-4" /> Search flights
        </button>
      </div>
    </form>
  );
}

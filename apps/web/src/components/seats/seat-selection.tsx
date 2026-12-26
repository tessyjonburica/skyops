'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, Baby, CircleAlert, RotateCw, Timer, TriangleAlert } from 'lucide-react';
import { cityOf } from '@/lib/airports';
import { API_URL } from '@/lib/api';
import type { SeatHold, SeatMap } from '@/lib/api/types';
import { formatDay } from '@/lib/format';
import {
  checkoutHref,
  holdKey,
  partyProblem,
  readSeatSelection,
  seatsNeeded,
  type Party,
  type SeatSelectionInput,
} from '@/lib/seat-params';
import { SeatGrid, SeatLegend } from './seat-grid';

/** Refresh the map this often, so seats others take show up while you choose. */
const POLL_MS = 15_000;

type MapState =
  | { kind: 'loading'; slow: boolean }
  | { kind: 'error'; message: string }
  | { kind: 'done'; map: SeatMap };
type Tagged = { key: string } & MapState;

function errorMessage(error: unknown): string {
  if (error instanceof TypeError) return 'We could not reach SkyOps. It may still be starting up.';
  return error instanceof Error ? error.message : 'Something went wrong.';
}

function useSeatMap(legId: string, holdId: string | null, refresh: number) {
  const [tagged, setTagged] = useState<Tagged | null>(null);
  const url = `${API_URL}/api/v1/legs/${legId}/seatmap${holdId ? `?holdId=${holdId}` : ''}`;
  const key = `${url}#${refresh}`;
  // Keep showing the last map for this leg while a refresh is in flight.
  const [last, setLast] = useState<{ legId: string; map: SeatMap } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const slow = setTimeout(() => setTagged({ key, kind: 'loading', slow: true }), 4000);
    fetch(url, { signal: controller.signal, cache: 'no-store' })
      .then(async (res) => {
        const body: unknown = await res.json().catch(() => null);
        if (!res.ok) {
          const b = body as { detail?: string; title?: string } | null;
          throw new Error(b?.detail ?? b?.title ?? `Seat map failed (${res.status})`);
        }
        setTagged({ key, kind: 'done', map: body as SeatMap });
        setLast({ legId, map: body as SeatMap });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setTagged({ key, kind: 'error', message: errorMessage(error) });
      })
      .finally(() => clearTimeout(slow));
    return () => {
      controller.abort();
      clearTimeout(slow);
    };
  }, [url, key, legId]);

  if (tagged && tagged.key === key) return tagged;
  if (last && last.legId === legId) return { kind: 'done', map: last.map } as const;
  return { kind: 'loading', slow: false } as const;
}

/** The API's clock (sim or live), so a 10-minute hold counts down at the right speed. */
function useApiClock() {
  const [clock, setClock] = useState<{ apiMs: number; realMs: number; speed: number } | null>(null);
  const [realNow, setRealNow] = useState(() => Date.now());
  useEffect(() => {
    fetch(`${API_URL}/api/v1/clock`, { cache: 'no-store' })
      .then((r) => r.json() as Promise<{ now: string; speed: number }>)
      .then((c) => setClock({ apiMs: Date.parse(c.now), realMs: Date.now(), speed: c.speed }))
      .catch(() => undefined);
    const tick = setInterval(() => setRealNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);
  /** Real seconds left until an API instant. */
  const secondsUntil = useCallback(
    (instant: string): number | null => {
      if (!clock) return null;
      const apiNow = clock.apiMs + (realNow - clock.realMs) * clock.speed;
      return Math.max(0, (Date.parse(instant) - apiNow) / clock.speed / 1000);
    },
    [clock, realNow],
  );
  return secondsUntil;
}

export function SeatSelection() {
  const params = useSearchParams();
  const input = useMemo(() => readSeatSelection(new URLSearchParams(params.toString())), [params]);
  if (!input) {
    return (
      <Notice tone="error" title="No flight chosen">
        Pick a flight from{' '}
        <Link className="underline" href="/search">
          search
        </Link>{' '}
        first.
      </Notice>
    );
  }
  return <SeatSelectionFor input={input} />;
}

function SeatSelectionFor({ input }: { input: SeatSelectionInput }) {
  const { legs, party } = input;
  const needed = seatsNeeded(party);
  const [active, setActive] = useState(0);
  const legId = legs[Math.min(active, legs.length - 1)] ?? '';
  const [holdId, setHoldId] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : window.sessionStorage.getItem(holdKey(legs)),
  );
  const [refresh, setRefresh] = useState(0);
  const [picks, setPicks] = useState<Record<string, string[]>>({});
  const [holds, setHolds] = useState<Record<string, SeatHold>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'error' | 'warn'; text: string } | null>(null);
  const secondsUntil = useApiClock();
  const state = useSeatMap(legId, holdId, refresh);

  useEffect(() => {
    const poll = setInterval(() => setRefresh((n) => n + 1), POLL_MS);
    return () => clearInterval(poll);
  }, []);

  const map = state.kind === 'done' ? state.map : null;
  // Our latest hold on this leg: the server's view (it may come from an earlier visit), else
  // the one we just made. An expired hold stays known here so the page can say it ran out.
  const lastHold = map?.hold ?? holds[legId] ?? null;
  const left = lastHold ? secondsUntil(lastHold.heldUntil) : null;
  const expired = left !== null && left <= 0;
  const hold = expired ? null : lastHold;

  // What we have picked on this leg: our edits, else what we hold. A pick that is no longer
  // open (someone else took it while we were choosing) drops out, with a note.
  const seatIndex = useMemo(
    () => new Map(map?.rows.flatMap((r) => r.seats).flatMap((s) => (s ? [[s.seatNo, s]] : []))),
    [map],
  );
  const wanted = picks[legId] ?? lastHold?.seats ?? [];
  const lost = wanted.filter((no) => {
    const s = seatIndex.get(no);
    return map && !(s && (s.status === 'OPEN' || s.mine));
  });
  const picked = wanted.filter((no) => !lost.includes(no));
  const pickedSet = new Set(picked);

  const toggle = (seatNo: string) => {
    setMessage(null);
    setPicks((p) => {
      const current = (p[legId] ?? lastHold?.seats ?? []).filter((n) => !lost.includes(n));
      const next = current.includes(seatNo)
        ? current.filter((n) => n !== seatNo)
        : [...current, seatNo].slice(-needed); // full: the oldest pick gives way
      return { ...p, [legId]: next };
    });
  };

  const holdSeats = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`${API_URL}/api/v1/legs/${legId}/seats/hold`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ holdId: holdId ?? undefined, party, seats: picked }),
      });
      const body: unknown = await res.json().catch(() => null);
      if (res.status === 409) {
        const b = body as { detail?: string; unavailable?: string[] };
        setMessage({ tone: 'warn', text: b.detail ?? 'A seat was just taken. Pick another.' });
        setPicks((p) => ({
          ...p,
          [legId]: picked.filter((n) => !(b.unavailable ?? []).includes(n)),
        }));
      } else if (!res.ok) {
        const b = body as { detail?: string; title?: string } | null;
        throw new Error(b?.detail ?? b?.title ?? `Hold failed (${res.status})`);
      } else {
        const h = body as SeatHold;
        window.sessionStorage.setItem(holdKey(legs), h.holdId);
        setHoldId(h.holdId);
        setHolds((all) => ({ ...all, [legId]: h }));
        setPicks((p) => Object.fromEntries(Object.entries(p).filter(([id]) => id !== legId)));
        if (active < legs.length - 1) setActive(active + 1);
      }
    } catch (error) {
      setMessage({ tone: 'error', text: errorMessage(error) });
    } finally {
      setBusy(false);
      setRefresh((n) => n + 1);
    }
  };

  const heldHere = !!hold && sameSeats(hold.seats, picked);
  // Every leg has a live hold: this one per the server, the others from this visit.
  const allHeld = legs.every((id) =>
    id === legId ? !!hold : !!holds[id] && (secondsUntil(holds[id].heldUntil) ?? 1) > 0,
  );
  const problem = partyProblem(party);

  return (
    <div className="space-y-6">
      {legs.length > 1 && (
        <nav aria-label="Flights in this trip" className="flex flex-wrap gap-2">
          {legs.map((id, i) => (
            <button
              key={id}
              type="button"
              onClick={() => setActive(i)}
              aria-current={i === active ? 'step' : undefined}
              className={`rounded-full px-4 py-1.5 text-sm font-medium ${
                i === active
                  ? 'bg-brand-navy text-white'
                  : 'bg-white text-brand-navy ring-1 ring-brand-navy/15'
              }`}
            >
              Flight {i + 1}
              {holds[id] && ' · held'}
            </button>
          ))}
        </nav>
      )}

      <div className="grid items-start gap-6 *:min-w-0 lg:grid-cols-[minmax(0,1fr)_21rem]">
        <section className="panel px-2 py-4 sm:p-6">
          <div>
            {state.kind === 'error' && !map ? (
              <Notice tone="error" title="Seat map unavailable">
                {state.message}{' '}
                <button
                  type="button"
                  className="inline-flex items-center gap-1 underline"
                  onClick={() => setRefresh((n) => n + 1)}
                >
                  <RotateCw aria-hidden className="size-3.5" /> Try again
                </button>
              </Notice>
            ) : map ? (
              <>
                <p className="mb-4 px-2 text-center text-sm text-light-text/80">
                  White seats are free. Seats with a cross are taken.
                </p>
                <SeatGrid
                  map={map}
                  picked={pickedSet}
                  onToggle={toggle}
                  disabled={busy || !!problem}
                />
              </>
            ) : (
              <p className="py-16 text-center text-sm text-light-text/75">
                {state.kind === 'loading' && state.slow
                  ? 'Waking up the server, this can take half a minute…'
                  : 'Loading seats…'}
              </p>
            )}
          </div>
        </section>

        <aside className="space-y-4 lg:sticky lg:top-6">
          <section className="panel p-5 sm:p-6">
            {map ? (
              <header className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h2 className="text-xl font-semibold">
                    {cityOf(map.origin)} to {cityOf(map.destination)}
                  </h2>
                  <p className="tabular text-sm text-light-text/75">
                    {map.flightNo} · {map.aircraftType}
                    <span className="font-sans"> · {formatDay(map.serviceDate)}</span>
                  </p>
                </div>
                <p className="text-sm text-light-text/70">
                  {map.available} {map.available === 1 ? 'seat' : 'seats'} available
                </p>
              </header>
            ) : (
              <div className="h-12 animate-pulse rounded bg-light-bg" />
            )}

            <PartySummary party={party} needed={needed} picked={picked.length} />
            {problem && (
              <Notice tone="error" title="Check the party">
                {problem}
              </Notice>
            )}

            {lost.length > 0 && (
              <Notice tone="warn" title="Seat taken while you were choosing">
                {lost.join(', ')} {lost.length === 1 ? 'is' : 'are'} no longer available. Pick
                another.
              </Notice>
            )}
            {message && (
              <Notice
                tone={message.tone}
                title={message.tone === 'warn' ? 'Seat taken' : 'Could not hold'}
              >
                {message.text}
              </Notice>
            )}
            {hold && left !== null && heldHere && (
              <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-status-ontime/10 px-3 py-1 text-sm font-medium text-brand-navy ring-1 ring-status-ontime/40">
                <Timer aria-hidden className="size-4 text-status-ontime" />
                {hold.seats.join(', ')} held for you ·{' '}
                <span className="tabular">{formatCountdown(left)}</span>
              </p>
            )}
            {expired && (
              <Notice tone="warn" title="Your hold ran out">
                The seats went back on sale. Pick again to hold them for another 10 minutes.
              </Notice>
            )}

            {/* On a phone the next step stays in reach at the bottom of the screen. */}
            <div
              data-bottom-bar
              className="mt-5 space-y-2 max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-30 max-lg:mt-0 max-lg:border-t max-lg:border-brand-navy/15 max-lg:bg-white max-lg:px-4 max-lg:pt-2 max-lg:pb-4"
            >
              <p className="text-center text-sm lg:hidden">
                {heldHere
                  ? `${picked.join(', ')} is kept for you. Next, your details.`
                  : picked.length > 0
                    ? `You chose ${picked.join(', ')}`
                    : `Tap ${needed === 1 ? 'a free seat' : `${needed} free seats`} to begin`}
              </p>
              <button
                type="button"
                data-tour="hold-seat"
                onClick={() => void holdSeats()}
                disabled={busy || picked.length !== needed || heldHere || !!problem}
                className={`btn w-full py-3 text-base ${heldHere ? 'btn-quiet' : 'btn-primary'} ${allHeld ? 'max-lg:hidden' : ''}`}
              >
                {busy
                  ? 'Holding…'
                  : heldHere
                    ? 'Seats held'
                    : `Hold ${needed === 1 ? 'seat' : `${needed} seats`} for 10 minutes`}
              </button>
              {allHeld ? (
                <Link href={checkoutHref(input)} className="btn btn-primary w-full py-3 text-base">
                  Continue to passenger details
                </Link>
              ) : (
                <button
                  type="button"
                  disabled
                  title={`Hold seats on ${legs.length === 1 ? 'the flight' : 'every flight'} first`}
                  className="btn btn-quiet w-full py-3 text-base max-lg:hidden"
                >
                  Continue to passenger details
                </button>
              )}
            </div>
          </section>
          <section aria-label="Seat map key" className="panel p-5 sm:p-6">
            <SeatLegend />
          </section>
          <Link
            href={input.back ?? '/search'}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-sky hover:underline"
          >
            <ArrowLeft aria-hidden className="size-4" /> Back to results
          </Link>
        </aside>
      </div>
    </div>
  );
}

function PartySummary({ party, needed, picked }: { party: Party; needed: number; picked: number }) {
  const people = [
    `${party.adults} ${party.adults === 1 ? 'adult' : 'adults'}`,
    party.children ? `${party.children} ${party.children === 1 ? 'child' : 'children'}` : null,
    party.infants ? `${party.infants} ${party.infants === 1 ? 'infant' : 'infants'}` : null,
  ].filter(Boolean);
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      <span className="font-medium">{people.join(', ')}</span>
      <span className="text-light-text/70">
        Pick {needed} {needed === 1 ? 'seat' : 'seats'} · {picked} of {needed} chosen
      </span>
      {party.infants > 0 && (
        <span className="inline-flex items-center gap-1 text-light-text/70">
          <Baby aria-hidden className="size-4" />
          Infants sit on an adult’s lap and need no seat
        </span>
      )}
    </div>
  );
}

function Notice({
  tone,
  title,
  children,
}: {
  tone: 'error' | 'warn';
  title: string;
  children: React.ReactNode;
}) {
  const Icon = tone === 'error' ? CircleAlert : TriangleAlert;
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`mt-4 flex gap-2 rounded-xl border p-3 text-sm ${
        tone === 'error'
          ? 'border-status-cancelled/40 bg-status-cancelled/10'
          : 'border-status-delayed/40 bg-status-delayed/10'
      }`}
    >
      <Icon
        aria-hidden
        className={`mt-0.5 size-4 shrink-0 ${tone === 'error' ? 'text-status-cancelled' : 'text-status-delayed'}`}
      />
      <div>
        <p className="font-medium">{title}</p>
        <p className="text-light-text/80">{children}</p>
      </div>
    </div>
  );
}

function sameSeats(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((s) => b.includes(s));
}

function formatCountdown(seconds: number): string {
  // Never show more than the 10 minutes a hold lasts (clock reads are a few ms apart).
  const s = Math.min(10 * 60, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

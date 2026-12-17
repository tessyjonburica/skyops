'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CalendarClock, CircleCheck, CircleSlash, Ticket } from 'lucide-react';
import { localDate, localTime, utcTime } from '@skyops/domain';
import { timeZoneOf } from '@/lib/airports';
import type { BookingSegment, BookingView } from '@/lib/api/types';
import { problemMessage, recallBooking } from '@/lib/booking-access';
import { formatDay } from '@/lib/format';
import { authFetch } from '@/lib/session';
import { Problem } from '../checkout/checkout';

/** "14:35 LT · 13:35Z" at the departure airport. */
const ltz = (iso: string, tz: string) => {
  const d = new Date(iso);
  return `${localTime(d, tz)} LT · ${utcTime(d)}Z`;
};

/**
 * Online check-in for a paid booking: one line per flight with its window state (on the sim
 * clock), a check-in button while it is open, and a link to the boarding passes after.
 */
export function CheckInPanel({ booking }: { booking: BookingView }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const flights = byLeg(booking.segments.filter((s) => s.status !== 'CANCELLED'));
  const passesHref = `/booking/${booking.locator}/boarding-pass`;

  const checkIn = async (legId: string) => {
    if (busy) return;
    setBusy(legId);
    setError(null);
    try {
      const res = await authFetch(`/api/v1/bookings/${booking.locator}/checkin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lastName: recallBooking(booking.locator) ?? booking.contactLastName,
          legId,
        }),
      });
      if (!res.ok) {
        setError(await problemMessage(res, 'Check-in failed'));
        return;
      }
      router.push(passesHref);
    } catch {
      setError('We could not reach SkyOps. Try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mt-6 border-t border-brand-navy/10 pt-5">
      <h3 className="font-semibold">Online check-in</h3>
      <p className="text-sm text-light-text/70">
        Opens 24 hours and closes 1 hour before departure.
      </p>
      <ul className="mt-3 space-y-2">
        {flights.map(({ first, segments }) => {
          const done = segments.every((s) => s.status === 'CHECKED_IN' || s.status === 'BOARDED');
          const { state, opensUtc, closesUtc } = first.checkIn;
          const tz = timeZoneOf(first.origin);
          return (
            <li
              key={first.legId}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-light-bg px-4 py-3"
            >
              <div className="text-sm">
                <p className="tabular font-medium">
                  {first.flightNo} · {first.origin} → {first.destination}
                </p>
                <p className="text-light-text/70">
                  {done ? (
                    <span className="inline-flex items-center gap-1 text-status-ontime">
                      <CircleCheck aria-hidden className="size-4" /> Checked in
                    </span>
                  ) : state === 'OPEN' ? (
                    <>
                      Open until <span className="tabular">{ltz(closesUtc, tz)}</span>
                    </>
                  ) : state === 'NOT_OPEN' ? (
                    <span className="inline-flex items-center gap-1">
                      <CalendarClock aria-hidden className="size-4" /> Opens{' '}
                      {formatDay(localDate(new Date(opensUtc), tz))}{' '}
                      <span className="tabular">{ltz(opensUtc, tz)}</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <CircleSlash aria-hidden className="size-4" /> Closed. See an agent at the
                      airport.
                    </span>
                  )}
                </p>
              </div>
              {done ? (
                <Link
                  href={passesHref}
                  className="inline-flex items-center gap-2 rounded-xl bg-brand-navy px-4 py-2 text-sm font-semibold text-white"
                >
                  <Ticket aria-hidden className="size-4" /> Boarding passes
                </Link>
              ) : (
                state === 'OPEN' && (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void checkIn(first.legId)}
                    className="rounded-xl bg-brand-sky px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                  >
                    {busy === first.legId ? 'Checking in…' : 'Check in'}
                  </button>
                )
              )}
            </li>
          );
        })}
      </ul>
      {error && <Problem title="Check-in">{error}</Problem>}
    </div>
  );
}

function byLeg(segments: BookingSegment[]) {
  const map = new Map<string, BookingSegment[]>();
  for (const s of segments) map.set(s.legId, [...(map.get(s.legId) ?? []), s]);
  return [...map.values()].flatMap((list) => (list[0] ? [{ first: list[0], segments: list }] : []));
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Baby, Search } from 'lucide-react';
import { localTime, utcTime } from '@skyops/domain';
import { FareRulesList } from '@/components/fare-rules-list';
import { cityOf } from '@/lib/airports';
import { API_URL } from '@/lib/api';
import type { BookingSegment, BookingView } from '@/lib/api/types';
import { noteBooking, problemMessage, recallBooking, rememberBooking } from '@/lib/booking-access';
import { formatDay, formatMoney } from '@/lib/format';
import { Problem } from '../checkout/checkout';
import { StatusBadge } from '../status-badge';
import { BookingStatusBadge } from './booking-status';
import { BookingHistory } from './booking-history';
import { CheckInPanel } from './checkin-panel';
import { ManagePanel } from './manage-panel';
import { OfferCards } from './offer-card';
import { PayPanel } from './pay-panel';

type State =
  | { kind: 'ask' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'done'; booking: BookingView };

/** Loads a booking by locator and last name; the actions slot gets the booking and a reload. */
export function useBooking(locator: string) {
  const [state, setState] = useState<State>(() =>
    recallBooking(locator) ? { kind: 'loading' } : { kind: 'ask' },
  );
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const lastName = recallBooking(locator);
    if (!lastName) return;
    const controller = new AbortController();
    fetch(
      `${API_URL}/api/v1/bookings/${encodeURIComponent(locator)}?lastName=${encodeURIComponent(lastName)}`,
      { cache: 'no-store', signal: controller.signal },
    )
      .then(async (res) => {
        if (!res.ok) throw new Error(await problemMessage(res, 'Could not load the booking'));
        const booking = (await res.json()) as BookingView;
        const leg = booking.segments.find((s) => s.status !== 'CANCELLED') ?? booking.segments[0];
        if (leg) {
          const trip = `${cityOf(leg.origin)} → ${cityOf(leg.destination)} · ${formatDay(leg.serviceDate)}`;
          noteBooking({ locator, lastName, trip });
        }
        setState({ kind: 'done', booking });
      })
      .catch((e: unknown) => {
        if (controller.signal.aborted) return;
        setState({
          kind: 'error',
          message:
            e instanceof TypeError
              ? 'We could not reach SkyOps. It may still be starting up.'
              : e instanceof Error
                ? e.message
                : 'Something went wrong.',
        });
      });
    return () => controller.abort();
  }, [locator, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const unlock = useCallback(
    (lastName: string) => {
      rememberBooking(locator, lastName);
      setState({ kind: 'loading' });
      reload();
    },
    [locator, reload],
  );
  return { state, reload, unlock };
}

export function BookingTrip({
  actions,
}: {
  actions?: (booking: BookingView, reload: () => void) => React.ReactNode;
}) {
  const { locator: raw } = useParams<{ locator: string }>();
  const locator = raw.toUpperCase();
  const { state, reload, unlock } = useBooking(locator);

  if (state.kind === 'ask' || state.kind === 'error') {
    return (
      <div className="space-y-4">
        <LookupForm locator={locator} onSubmit={unlock} />
        {state.kind === 'error' && <Problem title="Not found">{state.message}</Problem>}
      </div>
    );
  }
  if (state.kind === 'loading') {
    return <div className="h-96 animate-pulse panel" />;
  }
  const booking = state.booking;
  const cancelled = booking.segments.find(
    (s) => s.status !== 'CANCELLED' && s.legStatus === 'CANCELLED',
  );
  const version = `${booking.status}:${booking.segments.length}:${booking.totalMinor}`;
  return (
    <div className="space-y-6">
      <TripCard booking={booking}>
        {booking.status === 'HELD' &&
          (cancelled ? (
            <Problem title={`${cancelled.flightNo} has been cancelled`}>
              There is nothing to pay. Please book another flight.
            </Problem>
          ) : (
            <PayPanel booking={booking} onPaid={reload} />
          ))}
        {(booking.status === 'TICKETED' || booking.status === 'CHECKED_IN') && (
          <CheckInPanel booking={booking} />
        )}
        <OfferCards booking={booking} onDone={reload} />
        <ManagePanel booking={booking} onDone={reload} />
        {actions?.(booking, reload)}
      </TripCard>
      <BookingHistory locator={booking.locator} version={version} />
    </div>
  );
}

function LookupForm({
  locator,
  onSubmit,
}: {
  locator: string;
  onSubmit: (lastName: string) => void;
}) {
  const [lastName, setLastName] = useState('');
  return (
    <form
      className="panel p-6"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(lastName.trim());
      }}
    >
      <h2 className="text-lg font-semibold">
        Booking <span className="tabular">{locator}</span>
      </h2>
      <p className="mt-1 text-sm text-light-text/70">
        Enter the last name of anyone on the booking.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="block text-sm">
          <span className="font-medium">Last name</span>
          <input
            required
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            className="mt-1 block w-64 rounded-xl border border-brand-navy/25 bg-white px-3 py-2.5 text-base"
          />
        </label>
        <button type="submit" className="btn btn-primary">
          <Search aria-hidden className="size-4" /> Find booking
        </button>
      </div>
    </form>
  );
}

function TripCard({ booking, children }: { booking: BookingView; children?: React.ReactNode }) {
  // After a change the old flight's segments are cancelled; show them only for a closed booking.
  const closed = booking.status === 'CANCELLED' || booking.status === 'REFUNDED';
  const legs = groupByLeg(
    closed ? booking.segments : booking.segments.filter((s) => s.status !== 'CANCELLED'),
  );
  const rules = new Map(booking.rules.map((r) => [r.legId, r]));
  const infants = new Set(booking.passengers.filter((p) => p.type === 'INF').map((p) => p.id));
  const name = new Map(booking.passengers.map((p) => [p.id, `${p.firstName} ${p.lastName}`]));
  return (
    <div className="space-y-6">
      <section className="panel p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-light-text/75">Booking reference</p>
            <p className="tabular mt-1 text-4xl font-bold tracking-[0.12em] sm:text-5xl">
              {booking.locator}
            </p>
            <p className="mt-2 text-sm text-light-text/70">
              Sent to {booking.contactEmail} · total{' '}
              {formatMoney(booking.totalMinor, booking.currency)}
            </p>
          </div>
          <BookingStatusBadge status={booking.status} />
        </div>
        {booking.expiresAt && (
          <p className="mt-4 text-sm text-status-delayed">
            Pay by{' '}
            <span className="tabular">
              {localTime(new Date(booking.expiresAt), 'Africa/Lagos')} LT ·{' '}
              {utcTime(new Date(booking.expiresAt))}
            </span>{' '}
            or the seats go back on sale.
          </p>
        )}
        {children}
      </section>

      {legs.map(({ first, segments }) => (
        <section key={first.legId} className="panel p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">
              {cityOf(first.origin)} → {cityOf(first.destination)}
            </h2>
            <p className="text-sm text-light-text/70">
              {formatDay(first.serviceDate, { weekday: 'long', month: 'long' })}
            </p>
          </div>
          <p className="tabular mt-1 text-sm text-light-text/70">
            {first.flightNo} · {first.departureLocal} {first.origin} → {first.arrivalLocal}{' '}
            {first.destination} · class {first.fareClass}
            <span className="font-sans"> · local times</span>
          </p>
          {first.legStatus === 'CANCELLED' && (
            <div className="mt-2">
              <StatusBadge status="CANCELLED" />
            </div>
          )}
          {rules.get(first.legId) && (
            <div className="mt-2">
              <FareRulesList rules={rules.get(first.legId)!} currency={booking.currency} />
            </div>
          )}
          <table className="mt-4 w-full text-sm">
            <thead className="text-left text-xs text-light-text/75">
              <tr>
                <th className="py-1 font-medium">Passenger</th>
                <th className="py-1 font-medium">Seat</th>
                <th className="py-1 font-medium">E-ticket</th>
                <th className="py-1 text-right font-medium">Fare</th>
              </tr>
            </thead>
            <tbody>
              {segments.map((s) => (
                <tr key={s.id} className="border-t border-brand-navy/5">
                  <td className="py-2">
                    {infants.has(s.passengerId) && (
                      <Baby aria-label="Infant" className="mr-1 inline size-4" />
                    )}
                    {name.get(s.passengerId)}
                  </td>
                  <td className="tabular py-2">
                    {s.seatNo ?? (infants.has(s.passengerId) ? 'Lap' : '—')}
                  </td>
                  <td className="tabular py-2 text-light-text/70">{s.ticketNumber ?? '—'}</td>
                  <td className="py-2 text-right">{formatMoney(s.fareMinor, booking.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}

function groupByLeg(segments: BookingSegment[]) {
  const map = new Map<string, BookingSegment[]>();
  for (const s of segments) map.set(s.legId, [...(map.get(s.legId) ?? []), s]);
  return [...map.values()].flatMap((list) => {
    const first = list[0];
    return first ? [{ first, segments: list }] : [];
  });
}

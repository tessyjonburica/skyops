'use client';

import { useState } from 'react';
import { ArrowRightLeft, Ban, CreditCard } from 'lucide-react';
import { localTime, TEST_CARDS, utcTime } from '@skyops/domain';
import { timeZoneOf } from '@/lib/airports';
import type { BookingSegment, BookingView, ChangeOption, RefundQuote } from '@/lib/api/types';
import { problemMessage, recallBooking } from '@/lib/booking-access';
import { formatDay, formatMoney } from '@/lib/format';
import { authFetch } from '@/lib/session';
import { Problem } from '../checkout/checkout';

type Mode =
  | { kind: 'idle' }
  | { kind: 'cancel'; quote: RefundQuote }
  | { kind: 'change'; legId: string; options: ChangeOption[]; picked: ChangeOption | null };

const MANAGEABLE = ['HELD', 'TICKETED', 'CHECKED_IN', 'DISRUPTED'];

/** Change a flight or cancel the booking, with the fare rules' price shown before anything happens. */
export function ManagePanel({ booking, onDone }: { booking: BookingView; onDone: () => void }) {
  const [mode, setMode] = useState<Mode>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cardNumber, setCardNumber] = useState('');
  if (!MANAGEABLE.includes(booking.status)) return null;

  const lastName = recallBooking(booking.locator) ?? booking.contactLastName;
  const base = `/api/v1/bookings/${booking.locator}`;
  const changeable = byLeg(booking.segments).filter(({ segments }) =>
    segments.every((s) => s.status === 'CONFIRMED' || s.status === 'DISRUPTED'),
  );
  const disrupted =
    booking.status === 'DISRUPTED' ||
    booking.segments.some((s) => s.status !== 'CANCELLED' && s.legStatus === 'CANCELLED');
  const money = (minor: number) => formatMoney(minor, booking.currency);

  const call = async <T,>(path: string, init?: RequestInit): Promise<T | null> => {
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch(`${base}${path}`, init);
      if (!res.ok) {
        setError(await problemMessage(res, 'That did not work'));
        return null;
      }
      return (await res.json()) as T;
    } catch {
      setError('We could not reach SkyOps. Nothing was changed.');
      return null;
    } finally {
      setBusy(false);
    }
  };
  const post = (body: unknown): RequestInit => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const startCancel = async () => {
    const quote = await call<RefundQuote>('/cancel/quote', post({ lastName }));
    if (quote) setMode({ kind: 'cancel', quote });
  };
  const confirmCancel = async (quote: RefundQuote) => {
    const done = await call('/cancel', post({ lastName, expectedRefundMinor: quote.refundMinor }));
    if (done) {
      setMode({ kind: 'idle' });
      onDone();
    }
  };
  const startChange = async (legId: string) => {
    const options = await call<ChangeOption[]>(
      `/change-options?lastName=${encodeURIComponent(lastName)}&legId=${legId}`,
    );
    if (options) setMode({ kind: 'change', legId, options, picked: null });
  };
  const confirmChange = async (legId: string, option: ChangeOption) => {
    const due = option.quote.dueMinor;
    const done = await call(
      '/change',
      post({
        lastName,
        fromLegId: legId,
        toLegId: option.legId,
        expectedDueMinor: due,
        ...(due > 0 && {
          card: { number: cardNumber, expiry: '12/30', holder: booking.contactLastName },
        }),
      }),
    );
    if (done) {
      setMode({ kind: 'idle' });
      onDone();
    }
  };

  return (
    <div className="mt-6 border-t border-brand-navy/10 pt-5">
      <h3 className="font-semibold">Manage booking</h3>
      {disrupted && booking.status !== 'HELD' && (
        <p className="mt-1 text-sm text-status-delayed">
          Your trip was disrupted, so changes and refunds are free.
        </p>
      )}

      {mode.kind === 'idle' && (
        <div className="mt-3 flex flex-wrap gap-2">
          {booking.status !== 'HELD' &&
            changeable.map(({ first }) => (
              <button
                key={first.legId}
                type="button"
                disabled={busy}
                onClick={() => void startChange(first.legId)}
                className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium ring-1 ring-brand-navy/20 hover:bg-light-bg disabled:opacity-50"
              >
                <ArrowRightLeft aria-hidden className="size-4" /> Change {first.flightNo}
              </button>
            ))}
          <button
            type="button"
            disabled={busy}
            onClick={() => void startCancel()}
            className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium text-status-cancelled ring-1 ring-status-cancelled/40 hover:bg-status-cancelled/10 disabled:opacity-50"
          >
            <Ban aria-hidden className="size-4" /> Cancel booking
          </button>
        </div>
      )}

      {mode.kind === 'cancel' && (
        <div className="mt-3 rounded-xl bg-light-bg p-4 text-sm">
          <p>
            {mode.quote.refundMinor > 0 ? (
              <>
                You get <strong>{money(mode.quote.refundMinor)}</strong> back
                {mode.quote.forfeitMinor > 0 && <> and give up {money(mode.quote.forfeitMinor)}</>}.
              </>
            ) : booking.status === 'HELD' ? (
              'Nothing was paid, so nothing is refunded. The seats go back on sale.'
            ) : (
              <>
                This fare is non-refundable: you give up{' '}
                <strong>{money(mode.quote.forfeitMinor)}</strong>.
              </>
            )}
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void confirmCancel(mode.quote)}
              className="rounded-xl bg-status-cancelled px-4 py-2 font-semibold text-white disabled:opacity-50"
            >
              {busy ? 'Cancelling…' : 'Yes, cancel the booking'}
            </button>
            <button
              type="button"
              onClick={() => setMode({ kind: 'idle' })}
              className="rounded-xl px-4 py-2 ring-1 ring-brand-navy/20"
            >
              Keep it
            </button>
          </div>
        </div>
      )}

      {mode.kind === 'change' && (
        <div className="mt-3 space-y-3 text-sm">
          {mode.options.length === 0 ? (
            <p className="rounded-xl bg-light-bg p-4">
              No other flights on this route have room within 3 days.
            </p>
          ) : (
            <fieldset>
              <legend className="text-light-text/70">Pick a new flight (local times)</legend>
              <ul className="mt-2 space-y-2">
                {mode.options.map((o) => {
                  const tz = timeZoneOf(
                    booking.segments.find((s) => s.legId === mode.legId)?.origin ?? 'LOS',
                  );
                  const dep = new Date(o.departureUtc);
                  return (
                    <li key={o.legId}>
                      <label className="flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-xl bg-light-bg px-4 py-3 has-[:checked]:ring-2 has-[:checked]:ring-brand-sky">
                        <span className="flex items-center gap-3">
                          <input
                            type="radio"
                            name="change-option"
                            checked={mode.picked?.legId === o.legId}
                            onChange={() => setMode({ ...mode, picked: o })}
                          />
                          <span>
                            <span className="font-medium">{formatDay(o.serviceDate)}</span>{' '}
                            <span className="tabular">
                              {o.flightNo} · {o.departureLocal} → {o.arrivalLocal} · class{' '}
                              {o.fareClass}
                            </span>
                            <span className="tabular block text-xs text-light-text/75">
                              {localTime(dep, tz)} LT · {utcTime(dep)}
                            </span>
                          </span>
                        </span>
                        <span className="text-right">
                          <span className="font-semibold">
                            {o.quote.dueMinor > 0 ? `Pay ${money(o.quote.dueMinor)}` : 'Free'}
                          </span>
                          {o.quote.feeMinor > 0 && (
                            <span className="block text-xs text-light-text/75">
                              incl. {money(o.quote.feeMinor)} change fee
                            </span>
                          )}
                          {o.quote.refundMinor > 0 && (
                            <span className="block text-xs text-status-ontime">
                              {money(o.quote.refundMinor)} back
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          )}
          {mode.picked && mode.picked.quote.dueMinor > 0 && (
            <div className="rounded-xl bg-light-bg p-4">
              <label className="block">
                <span className="flex items-center gap-2 font-medium">
                  <CreditCard aria-hidden className="size-4" /> Test card number
                </span>
                <input
                  required
                  inputMode="numeric"
                  autoComplete="off"
                  value={cardNumber}
                  onChange={(e) => setCardNumber(e.target.value)}
                  className="tabular mt-1 w-full max-w-xs rounded-xl border border-brand-navy/25 bg-white px-3 py-2.5 text-base"
                />
              </label>
              <button
                type="button"
                onClick={() => setCardNumber(TEST_CARDS.approve.replace(/(\d{4})(?=\d)/g, '$1 '))}
                className="mt-2 rounded-full px-3 py-1 text-xs ring-1 ring-brand-navy/15 hover:bg-white"
              >
                Use test card · 4242…4242
              </button>
            </div>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy || !mode.picked}
              onClick={() => mode.picked && void confirmChange(mode.legId, mode.picked)}
              className="btn btn-primary px-4 py-2"
            >
              {busy ? 'Changing…' : 'Change flight'}
            </button>
            <button
              type="button"
              onClick={() => setMode({ kind: 'idle' })}
              className="rounded-xl px-4 py-2 ring-1 ring-brand-navy/20"
            >
              Back
            </button>
          </div>
        </div>
      )}
      {error && <Problem title="Manage booking">{error}</Problem>}
    </div>
  );
}

function byLeg(segments: BookingSegment[]) {
  const map = new Map<string, BookingSegment[]>();
  for (const s of segments.filter((x) => x.status !== 'CANCELLED')) {
    map.set(s.legId, [...(map.get(s.legId) ?? []), s]);
  }
  return [...map.values()].flatMap((list) => (list[0] ? [{ first: list[0], segments: list }] : []));
}

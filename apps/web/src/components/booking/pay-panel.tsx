'use client';

import { useState } from 'react';
import { CreditCard, Lock } from 'lucide-react';
import { TEST_CARDS } from '@skyops/domain';
import type { BookingView } from '@/lib/api/types';
import { problemMessage, recallBooking } from '@/lib/booking-access';
import { formatMoney } from '@/lib/format';
import { authFetch } from '@/lib/session';
import { Problem } from '../checkout/checkout';

/**
 * Simulated card payment. One Idempotency-Key per attempt: a double-click or a retry after a
 * network error reuses it (the API answers with the first result), and only a decline starts
 * a new attempt with a new key.
 */
export function PayPanel({ booking, onPaid }: { booking: BookingView; onPaid: () => void }) {
  const [number, setNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [holder, setHolder] = useState('');
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pay = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await authFetch(`/api/v1/bookings/${booking.locator}/pay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
        body: JSON.stringify({
          lastName: recallBooking(booking.locator) ?? booking.contactLastName,
          card: { number, expiry, holder },
        }),
      });
      if (res.ok) {
        onPaid();
        return;
      }
      if (res.status === 402) setKey(crypto.randomUUID()); // a decline: next try is a new attempt
      setError(await problemMessage(res, 'Payment failed'));
    } catch {
      setError('We could not reach SkyOps. Your card was not charged twice; try again.');
    } finally {
      setBusy(false);
    }
  };

  const fill = (n: string) => {
    setNumber(n.replace(/(\d{4})(?=\d)/g, '$1 '));
    setExpiry('12/30');
    setHolder(
      `${booking.passengers[0]?.firstName ?? ''} ${booking.passengers[0]?.lastName ?? ''}`.trim(),
    );
  };

  return (
    <form
      className="mt-6 border-t border-brand-navy/10 pt-6"
      onSubmit={(e) => {
        e.preventDefault();
        void pay();
      }}
    >
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <CreditCard aria-hidden className="size-5" /> Pay{' '}
        {formatMoney(booking.totalMinor, booking.currency)}
      </h2>
      <p className="mt-1 text-sm text-light-text/70">
        Simulated payment: no money moves and the card number is never stored. Use a test card:
      </p>
      <div className="mt-2 flex flex-wrap gap-2 text-xs">
        <button
          type="button"
          onClick={() => fill(TEST_CARDS.approve)}
          className="rounded-full px-3 py-1 ring-1 ring-brand-navy/15 hover:bg-light-bg"
        >
          Approves · 4242…4242
        </button>
        <button
          type="button"
          onClick={() => fill(TEST_CARDS.decline)}
          className="rounded-full px-3 py-1 ring-1 ring-brand-navy/15 hover:bg-light-bg"
        >
          Declines · 4000…0002
        </button>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-[2fr_1fr_2fr]">
        <label className="block text-sm">
          <span className="font-medium">Test card number</span>
          <input
            required
            inputMode="numeric"
            autoComplete="off"
            value={number}
            onChange={(e) => setNumber(e.target.value)}
            className="tabular mt-1 w-full rounded-lg border border-brand-navy/20 px-3 py-2"
          />
        </label>
        <label className="block text-sm">
          <span className="font-medium">Expiry (MM/YY)</span>
          <input
            required
            autoComplete="off"
            value={expiry}
            onChange={(e) => setExpiry(e.target.value)}
            className="tabular mt-1 w-full rounded-lg border border-brand-navy/20 px-3 py-2"
          />
        </label>
        <label className="block text-sm">
          <span className="font-medium">Name on card</span>
          <input
            required
            autoComplete="off"
            value={holder}
            onChange={(e) => setHolder(e.target.value)}
            className="mt-1 w-full rounded-lg border border-brand-navy/20 px-3 py-2"
          />
        </label>
      </div>
      {error && <Problem title="Not paid">{error}</Problem>}
      <button
        type="submit"
        data-tour="pay"
        disabled={busy}
        className="mt-4 inline-flex items-center gap-2 rounded-xl bg-brand-sky px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
      >
        <Lock aria-hidden className="size-4" /> {busy ? 'Paying…' : 'Pay now'}
      </button>
    </form>
  );
}

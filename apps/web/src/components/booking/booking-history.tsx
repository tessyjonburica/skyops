'use client';

import { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import { localDate, localTime, utcTime } from '@skyops/domain';
import { API_URL } from '@/lib/api';
import type { BookingHistoryEntry } from '@/lib/api/types';
import { recallBooking } from '@/lib/booking-access';
import { formatDay } from '@/lib/format';

const LABELS: Record<string, string> = {
  'booking.created': 'Booked, seats held for payment',
  'booking.confirmed': 'Payment received',
  'booking.ticketed': 'E-tickets issued',
  'booking.check_in': 'Checked in online',
  'booking.checked_in': 'Booking checked in',
  'booking.changed': 'Flight changed',
  'booking.cancelled': 'Booking cancelled',
  'booking.refunded': 'Refund issued',
  'booking.cancel_quote': 'Cancellation priced with the fare rules',
  'booking.expired': 'Not paid in time, seats released',
  'booking.disrupted': 'Disrupted by the airline',
  'booking.rebooked': 'Moved to a new flight by the airline',
  'booking.disrupted_no_flight': 'No flight in time: refund or voucher offered',
  'booking.offer_answered': 'Rebooking choice made',
  'booking.disruption_refund': 'Refund issued after a disruption',
  'booking.voucher_issued': 'Travel voucher issued',
  'booking.status_changed': 'Booking status updated by the airline',
  'payment.failed': 'Payment declined',
};

/** The booking's status history, newest last, in hub local time and UTC. */
export function BookingHistory({ locator, version }: { locator: string; version: string }) {
  const [entries, setEntries] = useState<BookingHistoryEntry[] | null>(null);
  useEffect(() => {
    const lastName = recallBooking(locator);
    if (!lastName) return;
    const controller = new AbortController();
    fetch(
      `${API_URL}/api/v1/bookings/${locator}/history?lastName=${encodeURIComponent(lastName)}`,
      { cache: 'no-store', signal: controller.signal },
    )
      .then(async (res) =>
        res.ok ? setEntries((await res.json()) as BookingHistoryEntry[]) : null,
      )
      .catch(() => undefined);
    return () => controller.abort();
  }, [locator, version]);

  if (!entries || entries.length === 0) return null;
  return (
    <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-brand-navy/10">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <History aria-hidden className="size-5" /> History
      </h2>
      <ol className="mt-3 space-y-2 text-sm">
        {entries.map((e, i) => {
          const at = new Date(e.at);
          return (
            <li key={`${e.action}-${i}`} className="flex flex-wrap justify-between gap-2">
              <span>{LABELS[e.action] ?? e.action}</span>
              <span className="tabular text-light-text/60">
                {formatDay(localDate(at, 'Africa/Lagos'))} · {localTime(at, 'Africa/Lagos')} LT ·{' '}
                {utcTime(at)}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

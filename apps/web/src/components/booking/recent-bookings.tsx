'use client';

import Link from 'next/link';
import { ArrowRight, Ticket } from 'lucide-react';
import { rememberBooking, useRecentBookings } from '@/lib/booking-access';
import { useSession } from '@/lib/session';
import { useEnterAs, useSlowAction } from '@/lib/switch-role';
import { SwitchNotice } from '../switch-notice';

/**
 * Bookings opened in this tab, one click from opening again, so the agent can pick up what the
 * passenger just booked. With none yet, the way to make one.
 */
export function RecentBookings() {
  const recent = useRecentBookings();
  const session = useSession();
  const enterAs = useEnterAs();
  const { busy, run, ...notice } = useSlowAction();
  if (!recent) return null;

  if (recent.length === 0) {
    const className = 'font-semibold text-brand-sky hover:underline disabled:opacity-60';
    return (
      <div className="mt-4 border-t border-brand-navy/10 pt-4 text-sm text-light-text/70">
        No booking to look up yet?{' '}
        {session?.user.role === 'AGENT' ? (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void run('book', () => enterAs('PASSENGER', '/search'))}
            className={className}
          >
            Book a flight as the passenger
          </button>
        ) : (
          <Link href="/search" className={className}>
            Book a flight
          </Link>
        )}
        {session?.user.role === 'AGENT' && ', then switch back here.'}
        <SwitchNotice {...notice} />
      </div>
    );
  }

  return (
    <section
      aria-labelledby="recent-bookings"
      className="mt-4 border-t border-brand-navy/10 pt-4 text-sm"
    >
      <h2 id="recent-bookings" className="font-medium">
        Opened in this tab
      </h2>
      <ul className="mt-2 space-y-2">
        {recent.map((b) => (
          <li key={b.locator}>
            <Link
              href={`/booking/${b.locator}`}
              onClick={() => rememberBooking(b.locator, b.lastName)}
              className="flex items-center gap-3 rounded-xl border border-brand-navy/10 px-4 py-2.5 hover:border-brand-sky/50 hover:bg-brand-sky/5"
            >
              <Ticket aria-hidden className="size-4 shrink-0 text-brand-sky" />
              <span className="tabular font-semibold">{b.locator}</span>
              <span className="min-w-0 flex-1 text-light-text/70">
                {b.lastName} · {b.trip}
              </span>
              <ArrowRight aria-hidden className="size-4 shrink-0 text-brand-sky" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

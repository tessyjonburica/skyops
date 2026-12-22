'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import { RecentBookings } from './recent-bookings';
import { rememberBooking } from '@/lib/booking-access';

/** Booking reference and last name; the name goes to sessionStorage, never the URL. */
export function ManageLookup() {
  const router = useRouter();
  const [locator, setLocator] = useState('');
  const [lastName, setLastName] = useState('');
  return (
    <form
      className="panel p-6"
      onSubmit={(e) => {
        e.preventDefault();
        const loc = locator.trim().toUpperCase();
        rememberBooking(loc, lastName.trim());
        router.push(`/booking/${loc}`);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <label className="block text-sm">
          <span className="font-medium">Booking reference</span>
          <input
            required
            value={locator}
            onChange={(e) => setLocator(e.target.value)}
            maxLength={6}
            pattern="[A-Za-z0-9]{6}"
            autoCapitalize="characters"
            placeholder="K7XQ2M"
            className="tabular mt-1 block w-full rounded-xl border border-brand-navy/25 bg-white px-3 py-2.5 text-base uppercase"
          />
        </label>
        <label className="block text-sm">
          <span className="font-medium">Last name</span>
          <input
            required
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            className="mt-1 block w-full rounded-xl border border-brand-navy/25 bg-white px-3 py-2.5 text-base"
          />
        </label>
        <button type="submit" className="btn btn-primary">
          <Search aria-hidden className="size-4" /> Find booking
        </button>
      </div>
      <p className="mt-3 text-xs text-light-text/75">
        Any passenger&apos;s last name works. Too many tries from one address are paused for a
        minute.
      </p>
      <RecentBookings />
    </form>
  );
}

import type { Metadata } from 'next';
import { Suspense } from 'react';
import { BookingTrip } from '@/components/booking/booking-trip';
import { PassengerShell } from '@/components/passenger-shell';

export const metadata: Metadata = { title: 'Your booking' };

export default function BookingPage() {
  return (
    <PassengerShell title="Your booking">
      {/* The locator is runtime data and the trip loads in the browser. */}
      <Suspense
        fallback={<div className="h-96 rounded-2xl bg-white shadow-lg ring-1 ring-brand-navy/10" />}
      >
        <BookingTrip />
      </Suspense>
    </PassengerShell>
  );
}

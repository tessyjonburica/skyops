import type { Metadata } from 'next';
import { Suspense } from 'react';
import { BookingTrip } from '@/components/booking/booking-trip';
import { ClientOnly } from '@/components/client-only';
import { PassengerShell } from '@/components/passenger-shell';

export const metadata: Metadata = { title: 'Your booking' };

export default function BookingPage() {
  return (
    <PassengerShell title="Your booking">
      {/* The locator is runtime data and the trip loads in the browser. */}
      <Suspense fallback={<div className="panel h-96" />}>
        <ClientOnly fallback={<div className="panel h-96" />}>
          <BookingTrip />
        </ClientOnly>
      </Suspense>
    </PassengerShell>
  );
}

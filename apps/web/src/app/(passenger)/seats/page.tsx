import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ClientOnly } from '@/components/client-only';
import { PassengerShell } from '@/components/passenger-shell';
import { SeatSelection } from '@/components/seats/seat-selection';

export const metadata: Metadata = { title: 'Choose seats' };

export default function SeatsPage() {
  return (
    <PassengerShell
      title="Choose your seats"
      intro="We hold the seats you pick for 10 minutes while you add passenger details."
      step="Seat"
    >
      {/* Reads the URL and talks to the API, so it renders in the browser. */}
      <Suspense fallback={<div className="panel h-96" />}>
        <ClientOnly fallback={<div className="panel h-96" />}>
          <SeatSelection />
        </ClientOnly>
      </Suspense>
    </PassengerShell>
  );
}

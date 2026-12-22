import type { Metadata } from 'next';
import { Suspense } from 'react';
import { BoardingPasses } from '@/components/booking/boarding-passes';
import { ClientOnly } from '@/components/client-only';
import { PassengerShell } from '@/components/passenger-shell';

export const metadata: Metadata = { title: 'Boarding passes' };

export default function BoardingPassPage() {
  return (
    <PassengerShell title="Boarding passes" width="max-w-3xl">
      <Suspense fallback={<div className="panel h-72" />}>
        <ClientOnly fallback={<div className="panel h-72" />}>
          <BoardingPasses />
        </ClientOnly>
      </Suspense>
    </PassengerShell>
  );
}

import type { Metadata } from 'next';
import { Suspense } from 'react';
import { BoardingPasses } from '@/components/booking/boarding-passes';
import { PassengerShell } from '@/components/passenger-shell';

export const metadata: Metadata = { title: 'Boarding passes' };

export default function BoardingPassPage() {
  return (
    <PassengerShell title="Boarding passes" width="max-w-3xl">
      <Suspense fallback={<div className="h-72 rounded-2xl bg-white shadow-lg" />}>
        <BoardingPasses />
      </Suspense>
    </PassengerShell>
  );
}

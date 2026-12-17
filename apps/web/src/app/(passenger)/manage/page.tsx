import type { Metadata } from 'next';
import { PassengerShell } from '@/components/passenger-shell';
import { ManageLookup } from '@/components/booking/manage-lookup';

export const metadata: Metadata = { title: 'Manage booking' };

export default function ManagePage() {
  return (
    <PassengerShell
      title="Manage booking"
      intro="Check in, change a flight, cancel, or get your boarding passes."
      width="max-w-3xl"
    >
      <ManageLookup />
    </PassengerShell>
  );
}

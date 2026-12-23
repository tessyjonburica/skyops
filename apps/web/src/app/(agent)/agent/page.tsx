import type { Metadata } from 'next';
import { ManageLookup } from '@/components/booking/manage-lookup';
import { PageGuide } from '@/components/page-guide';
import { PassengerShell } from '@/components/passenger-shell';

export const metadata: Metadata = { title: 'Reservations agent' };

/** Agents work on a booking with the same tools and fare rules as its passenger. */
export default function AgentPage() {
  return (
    <PassengerShell
      title="Reservations agent"
      intro="Find a booking by reference and last name, then change it, cancel it or check it in."
      width="max-w-3xl"
    >
      <ManageLookup />
      <PageGuide name="agent" className="mt-6" />
    </PassengerShell>
  );
}

import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PageGuide } from '@/components/page-guide';
import { PassengerShell } from '@/components/passenger-shell';
import { FlightCardSkeleton } from '@/components/search/flight-card';
import { SearchForm } from '@/components/search/search-form';
import { SearchResults } from '@/components/search/search-results';

export const metadata: Metadata = { title: 'Search flights' };

export default function SearchPage() {
  return (
    <PassengerShell
      title="Where are you flying?"
      intro="Direct from Lagos, or one stop through Lagos to anywhere on the network."
      step="Flight"
      footer="SkyOps Air is a fictional airline built as a portfolio project. Fares are illustrative, in Nigerian naira. Times are local at each airport."
    >
      <div className="space-y-8">
        {/* The form and results read the URL, so they render in the browser. */}
        <Suspense fallback={<div className="panel h-56" />}>
          <SearchForm />
        </Suspense>
        <PageGuide name="search" />
        <Suspense fallback={<FlightCardSkeleton />}>
          <SearchResults />
        </Suspense>
      </div>
    </PassengerShell>
  );
}

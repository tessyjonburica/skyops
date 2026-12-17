import type { Metadata } from 'next';
import Link from 'next/link';
import { AccountChip } from '@/components/account-chip';
import { Suspense } from 'react';
import { SearchForm } from '@/components/search/search-form';
import { SearchResults } from '@/components/search/search-results';
import { FlightCardSkeleton } from '@/components/search/flight-card';

export const metadata: Metadata = { title: 'Search flights' };

export default function SearchPage() {
  return (
    <main className="flex-1">
      <section className="bg-brand-navy pb-24 text-white">
        <div className="mx-auto max-w-5xl px-4 pt-6 sm:px-6">
          <div className="flex items-center justify-between gap-4">
            <Link
              href="/"
              className="tabular text-sm tracking-widest text-brand-sunrise hover:underline"
            >
              SKYOPS AIR
            </Link>
            <AccountChip />
          </div>
          <h1 className="mt-6 text-3xl font-semibold tracking-tight sm:text-4xl">
            Where are you flying?
          </h1>
          <p className="mt-2 text-white/70">
            Direct flights from Lagos, and one-stop connections through Lagos across the network.
          </p>
        </div>
      </section>

      <div className="mx-auto -mt-16 max-w-5xl space-y-10 px-4 pb-16 sm:px-6">
        {/* The form and results read the URL, so they render in the browser. */}
        <Suspense
          fallback={
            <div className="h-56 rounded-2xl bg-white shadow-lg ring-1 ring-brand-navy/10" />
          }
        >
          <SearchForm />
        </Suspense>
        <Suspense fallback={<FlightCardSkeleton />}>
          <SearchResults />
        </Suspense>
      </div>

      <footer className="mx-auto w-full max-w-5xl px-6 pb-10 text-xs text-light-text/50">
        SkyOps Air is a fictional airline for a portfolio project. Fares are illustrative and in
        Nigerian naira. Times are local at each airport.
      </footer>
    </main>
  );
}

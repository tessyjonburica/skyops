import type { Metadata } from 'next';
import Link from 'next/link';
import { AccountChip } from '@/components/account-chip';
import { Suspense } from 'react';
import { SeatSelection } from '@/components/seats/seat-selection';

export const metadata: Metadata = { title: 'Choose seats' };

export default function SeatsPage() {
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
            Choose your seats
          </h1>
          <p className="mt-2 text-white/70">
            We hold the seats you pick for 10 minutes while you add passenger details.
          </p>
        </div>
      </section>

      <div className="mx-auto -mt-16 max-w-5xl px-4 pb-16 sm:px-6">
        {/* Reads the URL and talks to the API, so it renders in the browser. */}
        <Suspense
          fallback={
            <div className="h-96 rounded-2xl bg-white shadow-lg ring-1 ring-brand-navy/10" />
          }
        >
          <SeatSelection />
        </Suspense>
      </div>

      <footer className="mx-auto w-full max-w-5xl px-6 pb-10 text-xs text-light-text/50">
        SkyOps Air is a fictional airline for a portfolio project. Seat maps are simplified.
      </footer>
    </main>
  );
}

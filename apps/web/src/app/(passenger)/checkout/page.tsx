import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Checkout } from '@/components/checkout/checkout';
import { PassengerShell } from '@/components/passenger-shell';

export const metadata: Metadata = { title: 'Passenger details' };

export default function CheckoutPage() {
  return (
    <PassengerShell
      title="Who's flying?"
      intro="Add each passenger, then we hold the booking while you pay."
    >
      <Suspense
        fallback={<div className="h-96 rounded-2xl bg-white shadow-lg ring-1 ring-brand-navy/10" />}
      >
        <Checkout />
      </Suspense>
    </PassengerShell>
  );
}

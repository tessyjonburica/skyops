import { Suspense } from 'react';
import { Check } from 'lucide-react';
import { AccountChip } from '@/components/account-chip';
import { Lockup } from '@/components/brand/mark';
import { RingPattern } from '@/components/brand/network-rings';
import { ClockControl } from '@/components/clock-control';
import { PassengerNav, PassengerNavLinks } from '@/components/passenger-nav';

/** The bar on top of every passenger page and the landing page. Sits on indigo. */
export function PassengerHeader() {
  return (
    <header className="relative z-20 mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-2 px-4 py-4 sm:px-6">
      <Lockup />
      <div className="order-last flex w-full items-center justify-between gap-4 md:order-none md:w-auto md:flex-1">
        <Suspense fallback={<PassengerNavLinks />}>
          <PassengerNav />
        </Suspense>
        <ClockControl short />
      </div>
      <div className="ml-auto">
        <AccountChip />
      </div>
    </header>
  );
}

export function PassengerFooter({ children }: { children?: React.ReactNode }) {
  return (
    <footer className="mt-auto border-t border-brand-navy/10">
      <p className="mx-auto max-w-6xl px-4 py-6 text-sm text-light-text/70 sm:px-6">
        {children ??
          'SkyOps Air is a fictional airline built as a portfolio project. No real payments are taken.'}
      </p>
    </footer>
  );
}

const STEPS = ['Flight', 'Seat', 'Passengers', 'Payment'] as const;

/** Where the visitor is on the way to a ticket. */
function BookingSteps({ current }: { current: (typeof STEPS)[number] }) {
  const at = STEPS.indexOf(current);
  return (
    <ol
      aria-label="Booking steps"
      className="mt-5 flex flex-wrap gap-x-3 gap-y-2 text-sm sm:gap-x-5"
    >
      {STEPS.map((s, i) => (
        <li
          key={s}
          aria-current={i === at ? 'step' : undefined}
          className={`inline-flex items-center gap-1.5 ${i === at ? 'font-semibold' : 'text-white/75'}`}
        >
          <span
            aria-hidden
            className={`grid size-5 place-items-center rounded-full text-xs font-semibold ${
              i === at ? 'bg-white text-brand-indigo' : 'ring-1 ring-white/50 ring-inset'
            }`}
          >
            {i < at ? <Check className="size-3" /> : i + 1}
          </span>
          {s}
        </li>
      ))}
    </ol>
  );
}

/** Indigo header and light body shared by the passenger pages. */
export function PassengerShell({
  title,
  intro,
  step,
  footer,
  children,
  width = 'max-w-6xl',
}: {
  title: string;
  intro?: string;
  /** Set on the pages of the booking flow. */
  step?: (typeof STEPS)[number];
  footer?: React.ReactNode;
  children: React.ReactNode;
  width?: string;
}) {
  return (
    <main className="flex flex-1 flex-col">
      <div className="on-dark relative bg-brand-indigo pb-20 text-white print:hidden">
        <div aria-hidden className="absolute inset-0 overflow-hidden">
          <RingPattern className="absolute -top-56 -right-56 size-[46rem] opacity-70" />
        </div>
        <PassengerHeader />
        <div className="relative mx-auto max-w-6xl px-4 pt-6 sm:px-6">
          <h1 className="display text-3xl sm:text-4xl">{title}</h1>
          {intro && <p className="mt-2 max-w-2xl text-white/85">{intro}</p>}
          {step && <BookingSteps current={step} />}
        </div>
      </div>
      <div className="relative mx-auto -mt-12 mb-16 w-full max-w-6xl px-4 sm:px-6 print:mt-0">
        <div className={width}>{children}</div>
      </div>
      <PassengerFooter>{footer}</PassengerFooter>
    </main>
  );
}

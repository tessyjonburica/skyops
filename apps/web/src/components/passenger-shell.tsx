import Link from 'next/link';
import { AccountChip } from '@/components/account-chip';
import { ClockControl } from '@/components/clock-control';

/** Navy header and light body shared by the passenger pages. */
export function PassengerShell({
  title,
  intro,
  children,
  width = 'max-w-5xl',
}: {
  title: string;
  intro?: string;
  children: React.ReactNode;
  width?: string;
}) {
  return (
    <main className="flex-1">
      <section className="bg-brand-navy pb-24 text-white">
        <div className={`mx-auto ${width} px-4 pt-6 sm:px-6`}>
          <div className="flex items-center justify-between gap-4">
            <Link
              href="/"
              className="tabular text-sm tracking-widest whitespace-nowrap text-brand-sunrise hover:underline"
            >
              SKYOPS AIR
            </Link>
            <div className="flex flex-wrap items-center justify-end gap-3">
              <ClockControl />
              <AccountChip />
            </div>
          </div>
          <h1 className="mt-6 text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
          {intro && <p className="mt-2 text-white/70">{intro}</p>}
        </div>
      </section>
      <div className={`mx-auto -mt-16 ${width} px-4 pb-16 sm:px-6`}>{children}</div>
      <footer className={`mx-auto w-full ${width} px-6 pb-10 text-xs text-light-text/50`}>
        SkyOps Air is a fictional airline for a portfolio project. No real payments are taken.
      </footer>
    </main>
  );
}

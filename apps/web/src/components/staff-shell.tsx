import Link from 'next/link';
import { AccountChip } from '@/components/account-chip';
import { ClockControl } from '@/components/clock-control';

/** Dark header and body for the staff side (ops, admin): ops tokens only. */
export function StaffShell({
  title,
  intro,
  children,
}: {
  title: string;
  intro?: string;
  children: React.ReactNode;
}) {
  return (
    <main className="flex-1 bg-ops-bg text-ops-text">
      <header className="border-b border-ops-border">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <Link
            href="/"
            className="tabular text-sm tracking-widest text-brand-sunrise hover:underline"
          >
            SKYOPS AIR
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <ClockControl />
            <AccountChip />
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-5xl px-6 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
        {intro && <p className="mt-2 text-ops-muted">{intro}</p>}
        <div className="mt-8">{children}</div>
      </div>
    </main>
  );
}

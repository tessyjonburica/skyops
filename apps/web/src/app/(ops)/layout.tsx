import { Suspense } from 'react';
import Link from 'next/link';
import { AccountChip } from '@/components/account-chip';
import { ApiStatus } from '@/components/api-status';
import { ClockControl } from '@/components/clock-control';
import { FeedToggle } from '@/components/ops/feed-toggle';
import { OpsNav } from '@/components/ops/ops-nav';

/** The operations side is dark and dense, like a real control centre. */
export default function OpsLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="flex min-h-full flex-1 flex-col bg-ops-bg text-ops-text">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-ops-border px-4 py-2">
        <div className="flex items-center gap-4">
          <Link href="/" className="tabular text-sm font-semibold tracking-widest">
            SKYOPS <span className="text-ops-muted">OCC</span>
          </Link>
          <Suspense>
            <OpsNav />
          </Suspense>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <FeedToggle />
          <ClockControl />
          <ApiStatus />
          <AccountChip />
        </div>
      </header>
      {children}
    </div>
  );
}

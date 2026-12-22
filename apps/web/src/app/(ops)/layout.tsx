import { Suspense } from 'react';
import { FeedToggle } from '@/components/ops/feed-toggle';
import { OpsNav } from '@/components/ops/ops-nav';
import { StaffHeader } from '@/components/staff-header';

/** The operations side is dark and dense, like a real control centre. */
export default function OpsLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="on-dark flex min-h-full flex-1 flex-col bg-ops-bg text-ops-text">
      <StaffHeader
        area="Control"
        tools={<FeedToggle />}
        nav={
          <Suspense>
            <OpsNav />
          </Suspense>
        }
      />
      {children}
    </div>
  );
}

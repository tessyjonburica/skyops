import Link from 'next/link';
import { ApiStatus } from '@/components/api-status';

/** The operations side is dark and dense, like a real control centre. */
export default function OpsLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="flex min-h-full flex-1 flex-col bg-ops-bg text-ops-text">
      <header className="flex items-center justify-between border-b border-ops-border px-6 py-3">
        <Link href="/" className="tabular text-sm font-semibold tracking-widest">
          SKYOPS <span className="text-ops-muted">OCC</span>
        </Link>
        <ApiStatus />
      </header>
      {children}
    </div>
  );
}

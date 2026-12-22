import { AccountChip } from '@/components/account-chip';
import { ApiStatus } from '@/components/api-status';
import { Lockup } from '@/components/brand/mark';
import { ClockControl } from '@/components/clock-control';

/** One header for every staff tool: name of the tool, its sections, then clock and account. */
export function StaffHeader({
  area,
  nav,
  tools,
}: {
  area: string;
  nav?: React.ReactNode;
  tools?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-ops-border bg-ops-surface px-4 py-2.5">
      <Lockup area={area} />
      {nav && (
        <div className="order-last w-full overflow-x-auto 2xl:order-none 2xl:w-auto">{nav}</div>
      )}
      <div className="ml-auto flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
        <ApiStatus />
        {tools}
        <ClockControl />
        <AccountChip />
      </div>
    </header>
  );
}

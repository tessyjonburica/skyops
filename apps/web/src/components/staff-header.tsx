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
    <header className="flex flex-wrap items-center gap-x-2 gap-y-2 border-b sm:gap-x-6 border-ops-border bg-ops-surface px-4 py-2.5">
      <Lockup area={area} />
      {nav && (
        <div className="order-last w-full overflow-x-auto 2xl:order-none 2xl:w-auto">{nav}</div>
      )}
      <div className="order-1 flex w-full flex-wrap items-center gap-x-4 gap-y-2 lg:order-none lg:ml-auto lg:w-auto">
        <span className="max-lg:hidden">
          <ApiStatus />
        </span>
        <ClockControl />
        {tools}
      </div>
      <div className="max-lg:ml-auto">
        <AccountChip />
      </div>
    </header>
  );
}

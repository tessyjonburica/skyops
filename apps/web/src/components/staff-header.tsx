import { AccountChip } from '@/components/account-chip';
import { ApiStatus } from '@/components/api-status';
import { Lockup } from '@/components/brand/mark';
import { ClockControl } from '@/components/clock-control';
import type { RoleTone } from '@/lib/demo-roles';

/**
 * One header for every staff tool: name of the tool, its sections, then clock and account. The
 * stripe on top is the colour of the role whose tool it is.
 */
export function StaffHeader({
  area,
  tone,
  nav,
}: {
  area: string;
  tone: RoleTone;
  nav?: React.ReactNode;
}) {
  return (
    <header
      data-tone={tone}
      className="flex flex-wrap items-center gap-x-2 gap-y-2 border-t-4 border-b border-t-role border-b-ops-border bg-ops-surface px-4 py-2.5 sm:gap-x-6"
    >
      <Lockup area={area} />
      {nav && <div className="order-last w-full 2xl:order-none 2xl:w-auto">{nav}</div>}
      <div className="order-1 flex w-full flex-wrap items-center gap-x-4 gap-y-2 lg:order-none lg:ml-auto lg:w-auto">
        <span className="max-lg:hidden">
          <ApiStatus />
        </span>
        <ClockControl />
      </div>
      <div className="max-lg:ml-auto">
        <AccountChip />
      </div>
    </header>
  );
}

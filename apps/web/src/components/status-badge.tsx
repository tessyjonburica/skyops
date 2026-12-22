import { legStatusStyle } from '@skyops/ui/tokens';
import type { LegStatus } from '@skyops/domain';
import {
  CircleCheck,
  CircleX,
  Clock,
  DoorOpen,
  Plane,
  PlaneLanding,
  PlaneTakeoff,
  Route,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';

const ICONS: Record<LegStatus, LucideIcon> = {
  SCHEDULED: Clock,
  DELAYED: TriangleAlert,
  BOARDING: DoorOpen,
  DEPARTED: PlaneTakeoff,
  AIRBORNE: Plane,
  DIVERTED: Route,
  LANDED: PlaneLanding,
  ARRIVED: CircleCheck,
  CANCELLED: CircleX,
};

/**
 * Status is never colour alone: every badge has an icon and a text label. `plain` drops the pill,
 * for tables where most rows are fine and the exceptions should stand out.
 */
export function StatusBadge({ status, plain = false }: { status: LegStatus; plain?: boolean }) {
  const style = legStatusStyle[status];
  const Icon = ICONS[status];
  if (plain) {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-xs whitespace-nowrap"
        style={{ color: style.color }}
      >
        <Icon aria-hidden className="size-3.5" /> {style.label}
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border whitespace-nowrap px-2.5 py-0.5 text-xs font-medium"
      style={{
        color: style.color,
        borderColor: `color-mix(in srgb, ${style.color} 40%, transparent)`,
        backgroundColor: `color-mix(in srgb, ${style.color} 10%, transparent)`,
      }}
    >
      <Icon aria-hidden className="size-3.5" />
      {style.label}
    </span>
  );
}

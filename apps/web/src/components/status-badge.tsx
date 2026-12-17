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

/** Status is never colour alone: every badge has an icon and a text label. */
export function StatusBadge({ status }: { status: LegStatus }) {
  const style = legStatusStyle[status];
  const Icon = ICONS[status];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium"
      style={{
        color: style.color,
        borderColor: `${style.color}55`,
        backgroundColor: `${style.color}14`,
      }}
    >
      <Icon aria-hidden className="size-3.5" />
      {style.label}
    </span>
  );
}

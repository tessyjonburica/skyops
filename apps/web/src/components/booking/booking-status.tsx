import {
  Ban,
  CircleCheck,
  Clock,
  RotateCcw,
  Ticket,
  TriangleAlert,
  UserCheck,
  type LucideIcon,
} from 'lucide-react';

type Status =
  | 'HELD'
  | 'CONFIRMED'
  | 'TICKETED'
  | 'CHECKED_IN'
  | 'DISRUPTED'
  | 'CANCELLED'
  | 'REFUNDED'
  | 'EXPIRED';

const LOOK: Record<Status, { label: string; icon: LucideIcon; className: string }> = {
  HELD: {
    label: 'Awaiting payment',
    icon: Clock,
    className: 'text-status-delayed ring-status-delayed/40 bg-status-delayed/10',
  },
  CONFIRMED: {
    label: 'Paid',
    icon: CircleCheck,
    className: 'text-status-ontime ring-status-ontime/40 bg-status-ontime/10',
  },
  TICKETED: {
    label: 'Ticketed',
    icon: Ticket,
    className: 'text-status-ontime ring-status-ontime/40 bg-status-ontime/10',
  },
  CHECKED_IN: {
    label: 'Checked in',
    icon: UserCheck,
    className: 'text-status-airborne ring-status-airborne/40 bg-status-airborne/10',
  },
  DISRUPTED: {
    label: 'Disrupted',
    icon: TriangleAlert,
    className: 'text-status-delayed ring-status-delayed/40 bg-status-delayed/10',
  },
  CANCELLED: {
    label: 'Cancelled',
    icon: Ban,
    className: 'text-status-cancelled ring-status-cancelled/40 bg-status-cancelled/10',
  },
  REFUNDED: {
    label: 'Refunded',
    icon: RotateCcw,
    className: 'text-status-scheduled ring-status-scheduled/40 bg-status-scheduled/10',
  },
  EXPIRED: {
    label: 'Expired',
    icon: Ban,
    className: 'text-status-scheduled ring-status-scheduled/40 bg-status-scheduled/10',
  },
};

/** Booking status: always icon plus label, never colour alone. */
export function BookingStatusBadge({ status }: { status: string }) {
  const look = LOOK[status as Status] ?? LOOK.HELD;
  const Icon = look.icon;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-medium ring-1 ${look.className}`}
    >
      <Icon aria-hidden className="size-4" /> {look.label}
    </span>
  );
}

import {
  CircleCheck,
  CircleX,
  ClipboardList,
  History,
  ShieldCheck,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import type { RecoveryPlanSummary } from '@/lib/api/types';

type PlanStatus = RecoveryPlanSummary['status'];

const STYLE: Record<PlanStatus, { icon: LucideIcon; label: string; className: string }> = {
  PROPOSED: {
    icon: ClipboardList,
    label: 'Waiting for review',
    className: 'text-status-delayed border-status-delayed/40 bg-status-delayed/10',
  },
  APPROVED: {
    icon: ShieldCheck,
    label: 'Approved',
    className: 'text-status-airborne border-status-airborne/40 bg-status-airborne/10',
  },
  APPLIED: {
    icon: CircleCheck,
    label: 'Applied',
    className: 'text-status-ontime border-status-ontime/40 bg-status-ontime/10',
  },
  ROLLED_BACK: {
    icon: Undo2,
    label: 'Rolled back',
    className: 'text-status-scheduled border-status-scheduled/40 bg-status-scheduled/10',
  },
  STALE: {
    icon: History,
    label: 'Out of date',
    className: 'text-status-diverted border-status-diverted/40 bg-status-diverted/10',
  },
  DISCARDED: {
    icon: CircleX,
    label: 'Discarded',
    className: 'text-status-scheduled border-status-scheduled/40 bg-status-scheduled/10',
  },
};

/** Plan status: icon + label, never colour alone. */
export function PlanStatusBadge({ status }: { status: PlanStatus }) {
  const { icon: Icon, label, className } = STYLE[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${className}`}
    >
      <Icon aria-hidden className="size-3.5" />
      {label}
    </span>
  );
}

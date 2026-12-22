import { CircleCheck, OctagonX, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { Verdict } from '@/lib/api/types';

const STYLE: Record<Verdict, { icon: LucideIcon; label: string; className: string }> = {
  LEGAL: {
    icon: CircleCheck,
    label: 'Legal',
    className: 'text-status-ontime border-status-ontime/40 bg-status-ontime/10',
  },
  WARNING: {
    icon: TriangleAlert,
    label: 'Warning',
    className: 'text-status-delayed border-status-delayed/40 bg-status-delayed/10',
  },
  ILLEGAL: {
    icon: OctagonX,
    label: 'Illegal',
    className: 'text-status-cancelled border-status-cancelled/40 bg-status-cancelled/10',
  },
};

export const verdictText = (v: Verdict) => STYLE[v].label;
export const verdictTone = (v: Verdict) => STYLE[v].className;

/** Legality is never colour alone: icon + label, like StatusBadge. */
export function LegalityBadge({
  verdict,
  compact = false,
  plain = false,
}: {
  verdict: Verdict;
  compact?: boolean;
  /** No pill: for tables where the exceptions should stand out. */
  plain?: boolean;
}) {
  const { icon: Icon, label, className } = STYLE[verdict];
  if (plain) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-ops-muted">
        <Icon aria-hidden className="size-3" /> {label}
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-medium ${className} ${
        compact ? 'px-1.5 py-px text-[11px]' : 'px-2.5 py-0.5 text-xs'
      }`}
    >
      <Icon aria-hidden className={compact ? 'size-3' : 'size-3.5'} />
      {label}
    </span>
  );
}

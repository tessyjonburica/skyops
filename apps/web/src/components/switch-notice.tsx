import { CircleAlert, Loader2 } from 'lucide-react';

/** Why a role switch is taking long, or that it failed. Nothing while all is well. */
export function SwitchNotice({ slow, error }: { slow: boolean; error: string | null }) {
  if (!slow && !error) return null;
  return (
    <p
      role={error ? 'alert' : 'status'}
      className="on-dark fixed inset-x-4 bottom-4 z-[60] mx-auto flex max-w-lg items-center gap-2 rounded-xl bg-brand-navy px-4 py-3 text-sm text-white shadow-2xl ring-1 ring-white/25"
    >
      {error ? (
        <CircleAlert aria-hidden className="size-4 shrink-0 text-status-delayed" />
      ) : (
        <Loader2 aria-hidden className="size-4 shrink-0 animate-spin text-brand-sunrise" />
      )}
      {error ?? 'Waking the free server up. The first visit can take about a minute.'}
    </p>
  );
}

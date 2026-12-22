'use client';

import { Loader2, Lock } from 'lucide-react';
import { demoName, demoRole, type Role } from '@/lib/demo-roles';
import { useEnterAs, useSlowAction, useSwitchingAway } from '@/lib/switch-role';
import { useHydrated } from '@/lib/use-hydrated';
import { SwitchNotice } from './switch-notice';

/**
 * Shown instead of a page the current role can't use: who it is for, and one click to become them
 * without leaving the page. Quiet while the browser is still finding out who is signed in.
 */
export function RoleGate({
  role,
  title,
  children,
}: {
  role: Role;
  title: string;
  children: React.ReactNode;
}) {
  const hydrated = useHydrated();
  const switchingAway = useSwitchingAway();
  const enterAs = useEnterAs();
  const { busy, run, ...notice } = useSlowAction();
  if (!hydrated || switchingAway) {
    return (
      <p role="status" className="m-6 flex items-center gap-2 text-ops-muted">
        <Loader2 aria-hidden className="size-4 animate-spin" /> One moment…
      </p>
    );
  }
  const { label, icon: Icon } = demoRole(role);
  return (
    <section className="mx-auto my-10 w-[calc(100%-2rem)] max-w-xl rounded-2xl border border-ops-border bg-ops-surface p-6 text-ops-text">
      <p className="flex items-center gap-2 font-medium">
        <Lock aria-hidden className="size-4" /> {title}
      </p>
      <p className="mt-1 text-sm text-ops-muted">
        {children} Switch to {demoName(role)}&apos;s demo account and carry on from here.
      </p>
      <button
        type="button"
        disabled={busy !== null}
        onClick={() =>
          void run(role, () => enterAs(role, window.location.pathname + window.location.search))
        }
        className="mt-4 inline-flex items-center gap-2 rounded-xl bg-brand-sky px-4 py-2 text-sm font-semibold text-white disabled:opacity-70"
      >
        {busy ? (
          <Loader2 aria-hidden className="size-4 animate-spin" />
        ) : (
          <Icon aria-hidden className="size-4" />
        )}
        Continue as {label.toLowerCase()}
      </button>
      <SwitchNotice {...notice} />
    </section>
  );
}

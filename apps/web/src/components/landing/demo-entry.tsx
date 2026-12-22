'use client';

import { createContext, useContext, useEffect } from 'react';
import { Compass, Loader2 } from 'lucide-react';
import { SwitchNotice } from '@/components/switch-notice';
import { useTourStep } from '@/components/tour/tour-panel';
import { wakeApi } from '@/lib/api';
import { DEMO_ROLES } from '@/lib/demo-roles';
import { useEnterAs, useSlowAction, type SlowAction } from '@/lib/switch-role';
import { endTour, startTour } from '@/lib/tour';

const EntryContext = createContext<SlowAction | null>(null);

function useEntry(): SlowAction {
  const entry = useContext(EntryContext);
  if (!entry) throw new Error('Wrap the landing page in <DemoEntry>');
  return entry;
}

/**
 * One-click ways into the demo. The free API sleeps when idle, so opening the landing page wakes
 * it, and a slow sign-in says why instead of hanging.
 */
export function DemoEntry({ children }: { children: React.ReactNode }) {
  const action = useSlowAction();
  useEffect(wakeApi, []);
  return (
    <EntryContext value={action}>
      {children}
      <SwitchNotice {...action} />
    </EntryContext>
  );
}

export function StartTourButton() {
  const { busy, run } = useEntry();
  const openStep = useTourStep();
  return (
    <button
      type="button"
      disabled={busy !== null}
      onClick={() =>
        void run('tour', async () => {
          await openStep({ step: 0, folded: false, planId: null, locator: null });
          startTour();
        })
      }
      className="btn btn-accent px-6 py-3 text-base"
    >
      {busy === 'tour' ? (
        <Loader2 aria-hidden className="size-4 animate-spin" />
      ) : (
        <Compass aria-hidden className="size-4" />
      )}
      Take the 5-step tour
    </button>
  );
}

export function RoleCards() {
  const { busy, run } = useEntry();
  const enterAs = useEnterAs();
  return (
    <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
      {DEMO_ROLES.map(({ role, label, body, home, icon: Icon }) => (
        <li key={role} className="max-lg:last:col-span-full lg:col-span-2 lg:nth-[-n+2]:col-span-3">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void run(role, async () => {
                await enterAs(role, home);
                endTour();
              })
            }
            className="group flex h-full w-full flex-col items-start rounded-2xl border border-brand-navy/10 bg-white p-6 text-left transition-colors hover:border-brand-sky disabled:opacity-60"
          >
            {busy === role ? (
              <Loader2 aria-hidden className="size-6 animate-spin text-brand-sky" />
            ) : (
              <Icon aria-hidden className="size-6 text-brand-sky" />
            )}
            <span className="mt-4 block text-lg font-semibold group-hover:text-brand-sky">
              {label}
            </span>
            <span className="mt-2 block text-sm leading-relaxed text-light-text/80">{body}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

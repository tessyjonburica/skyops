'use client';

import { createContext, useContext, useEffect } from 'react';
import { ArrowRight, Check, Compass, Loader2 } from 'lucide-react';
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

/** One card per role, each in its own colour: who you become, what you can try, and the way in. */
export function RoleCards() {
  const { busy, run } = useEntry();
  const enterAs = useEnterAs();
  return (
    <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-6">
      {DEMO_ROLES.map(({ role, slug, label, body, tries, home, icon: Icon }) => (
        <li
          key={role}
          data-tone={slug}
          className="max-lg:last:col-span-full lg:col-span-2 lg:nth-[-n+2]:col-span-3"
        >
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void run(role, async () => {
                await enterAs(role, home);
                endTour();
              })
            }
            className="group flex h-full w-full flex-col overflow-hidden rounded-2xl bg-white text-left ring-1 ring-brand-navy/10 transition-shadow hover:shadow-xl hover:ring-2 hover:ring-role disabled:opacity-60"
          >
            <span className="flex w-full items-center justify-between gap-3 bg-role px-6 py-5 text-role-ink">
              <span className="display text-xl">{label}</span>
              <Icon aria-hidden className="size-7 shrink-0" />
            </span>
            <span className="flex w-full flex-1 flex-col px-6 py-5">
              <span className="block leading-relaxed">{body}</span>
              <span className="mt-4 mb-6 block space-y-2 text-sm">
                {tries.map((t) => (
                  <span key={t} className="flex items-start gap-2">
                    <span
                      aria-hidden
                      className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full bg-role text-role-ink"
                    >
                      <Check className="size-3" />
                    </span>
                    {t}
                  </span>
                ))}
              </span>
              <span className="mt-auto inline-flex items-center gap-2 font-semibold">
                {busy === role ? (
                  <>
                    <Loader2 aria-hidden className="size-4 animate-spin" /> Opening…
                  </>
                ) : (
                  <>
                    Start here
                    <ArrowRight
                      aria-hidden
                      className="size-4 transition-transform group-hover:translate-x-1"
                    />
                  </>
                )}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

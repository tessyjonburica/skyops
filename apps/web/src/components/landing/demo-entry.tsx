'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  CircleAlert,
  Compass,
  Loader2,
  PlaneTakeoff,
  Radar,
  ShieldCheck,
  Ticket,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useTourStep } from '@/components/tour/tour-panel';
import { API_URL } from '@/lib/api';
import { endTour, startTour } from '@/lib/tour';
import { HOME_BY_ROLE, signInAsDemo, type Session } from '@/lib/session';

type Role = Session['user']['role'];

const ROLES: Array<{ role: Role; title: string; body: string; icon: LucideIcon }> = [
  {
    role: 'PASSENGER',
    title: 'Passenger',
    body: 'Search flights, pick a seat, book, check in and get rebooked when things go wrong.',
    icon: PlaneTakeoff,
  },
  {
    role: 'OPS_CONTROLLER',
    title: 'Ops controller',
    body: 'Watch the network live, manage gates and turnarounds, approve recovery plans.',
    icon: Radar,
  },
  {
    role: 'CREW_SCHEDULER',
    title: 'Crew scheduler',
    body: 'Build rosters and see exactly why a pilot is legal, close to a limit, or illegal.',
    icon: Users,
  },
  {
    role: 'AGENT',
    title: 'Reservations agent',
    body: 'Find a booking by reference and last name, then change it, cancel it or check it in.',
    icon: Ticket,
  },
  {
    role: 'ADMIN',
    title: 'Admin',
    body: 'Run the business clock and put the shared demo back to its starting point.',
    icon: ShieldCheck,
  },
];

interface Entry {
  busy: string | null;
  enter: (key: string, run: () => Promise<void>) => Promise<void>;
}
const EntryContext = createContext<Entry | null>(null);

function useEntry(): Entry {
  const entry = useContext(EntryContext);
  if (!entry) throw new Error('Wrap the landing page in <DemoEntry>');
  return entry;
}

/**
 * One-click ways into the demo. The free API sleeps when idle, so opening the landing page wakes
 * it, and a slow sign-in says why instead of hanging.
 */
export function DemoEntry({ children }: { children: React.ReactNode }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch(`${API_URL}/health`, { cache: 'no-store' }).catch(() => undefined);
  }, []);

  const enter = async (key: string, run: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    setError(null);
    const timer = setTimeout(() => setSlow(true), 3000);
    try {
      await run();
    } catch (e) {
      setError(
        e instanceof TypeError
          ? 'We could not reach SkyOps. It may still be waking up; try again in a moment.'
          : e instanceof Error
            ? e.message
            : 'Sign-in failed.',
      );
    } finally {
      clearTimeout(timer);
      setSlow(false);
      setBusy(null);
    }
  };

  return (
    <EntryContext value={{ busy, enter }}>
      {children}
      {(slow || error) && (
        <p
          role={error ? 'alert' : 'status'}
          className="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-lg items-center gap-2 rounded-xl bg-brand-navy px-4 py-3 text-sm text-white shadow-2xl ring-1 ring-white/25"
        >
          {error ? (
            <CircleAlert aria-hidden className="size-4 shrink-0 text-status-delayed" />
          ) : (
            <Loader2 aria-hidden className="size-4 shrink-0 animate-spin text-brand-sunrise" />
          )}
          {error ?? 'Waking the free server up. The first visit can take about a minute.'}
        </p>
      )}
    </EntryContext>
  );
}

export function StartTourButton() {
  const { busy, enter } = useEntry();
  const openStep = useTourStep();
  return (
    <button
      type="button"
      disabled={busy !== null}
      onClick={() =>
        void enter('tour', async () => {
          await openStep({ step: 0, folded: false, planId: null, locator: null });
          startTour();
        })
      }
      className="inline-flex items-center gap-2 rounded-xl bg-brand-sky px-5 py-2.5 font-semibold text-white disabled:opacity-70"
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
  const { busy, enter } = useEntry();
  const router = useRouter();
  return (
    <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {ROLES.map(({ role, title, body, icon: Icon }) => (
        <li key={role}>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void enter(role, async () => {
                await signInAsDemo(role);
                endTour();
                router.push(HOME_BY_ROLE[role]);
              })
            }
            className="group flex h-full w-full flex-col items-start rounded-2xl border border-brand-navy/10 bg-white p-6 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-brand-sky/40 hover:shadow-md disabled:opacity-60"
          >
            {busy === role ? (
              <Loader2 aria-hidden className="size-6 animate-spin text-brand-sky" />
            ) : (
              <Icon aria-hidden className="size-6 text-brand-sky" />
            )}
            <span className="mt-4 block font-semibold group-hover:text-brand-sky">{title}</span>
            <span className="mt-2 block text-sm leading-relaxed text-light-text/70">{body}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

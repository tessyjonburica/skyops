'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CircleCheck, Lock, RotateCcw, TriangleAlert } from 'lucide-react';
import { problemMessage } from '@/lib/booking-access';
import { authFetch, useSession } from '@/lib/session';

interface ResetResult {
  firstDate: string;
  lastDate: string;
  legs: number;
  seatsSold: number;
  bookingsRemoved: number;
  usersRemoved: number;
}

type State =
  | { kind: 'idle' }
  | { kind: 'confirm' }
  | { kind: 'running' }
  | { kind: 'done'; result: ResetResult }
  | { kind: 'error'; message: string };

/** "Reset demo" with an inline confirmation; admins only. */
export function DemoReset() {
  const session = useSession();
  const [state, setState] = useState<State>({ kind: 'idle' });

  if (session?.user.role !== 'ADMIN') {
    return (
      <section className="rounded-2xl border border-ops-border bg-ops-surface p-6">
        <p className="flex items-center gap-2 font-medium">
          <Lock aria-hidden className="size-4" /> Admins only
        </p>
        <p className="mt-1 text-sm text-ops-muted">
          Sign in with the demo admin account to manage the shared demo.
        </p>
        <Link
          href="/login"
          className="mt-4 inline-block rounded-xl bg-brand-sky px-4 py-2 text-sm font-semibold text-white"
        >
          Sign in
        </Link>
      </section>
    );
  }

  const reset = async () => {
    setState({ kind: 'running' });
    try {
      const res = await authFetch('/api/v1/admin/demo/reset', { method: 'POST' });
      if (!res.ok) {
        setState({ kind: 'error', message: await problemMessage(res, 'Reset failed') });
        return;
      }
      setState({ kind: 'done', result: (await res.json()) as ResetResult });
    } catch {
      setState({ kind: 'error', message: 'We could not reach SkyOps. Try again.' });
    }
  };

  return (
    <section className="rounded-2xl border border-ops-border bg-ops-surface p-6">
      <h2 className="text-lg font-semibold">Demo data</h2>
      <p className="mt-1 text-sm text-ops-muted">
        Everyone shares this demo. It returns to the seed every night at 03:00 Lagos time; reset it
        now if someone has left it in a strange state.
      </p>

      {(state.kind === 'idle' || state.kind === 'done' || state.kind === 'error') && (
        <button
          type="button"
          onClick={() => setState({ kind: 'confirm' })}
          className="mt-4 inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold ring-1 ring-status-delayed/60 hover:bg-status-delayed/10"
        >
          <RotateCcw aria-hidden className="size-4" /> Reset demo
        </button>
      )}

      {state.kind === 'confirm' && (
        <div
          role="alertdialog"
          aria-labelledby="reset-title"
          className="mt-4 rounded-xl border border-status-delayed/50 bg-status-delayed/10 p-4"
        >
          <p id="reset-title" className="flex items-center gap-2 font-medium">
            <TriangleAlert aria-hidden className="size-4 text-status-delayed" /> Reset the demo for
            everyone?
          </p>
          <p className="mt-1 text-sm text-ops-muted">
            Every booking and registered account is removed, flights go back to plan, and the seed
            is loaded again. Demo logins keep working.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => void reset()}
              className="rounded-xl bg-status-delayed px-4 py-2 text-sm font-semibold text-ops-bg"
            >
              Yes, reset now
            </button>
            <button
              type="button"
              onClick={() => setState({ kind: 'idle' })}
              className="rounded-xl px-4 py-2 text-sm ring-1 ring-ops-border"
            >
              Keep it
            </button>
          </div>
        </div>
      )}

      {state.kind === 'running' && (
        <p className="mt-4 text-sm text-ops-muted" role="status">
          Resetting… this takes a few seconds.
        </p>
      )}
      {state.kind === 'done' && (
        <p className="mt-4 flex items-start gap-2 text-sm" role="status">
          <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-status-ontime" />
          <span>
            Done. Removed {state.result.bookingsRemoved} bookings and {state.result.usersRemoved}{' '}
            accounts. {state.result.legs.toLocaleString('en-GB')} flights from{' '}
            <span className="tabular">{state.result.firstDate}</span> to{' '}
            <span className="tabular">{state.result.lastDate}</span>,{' '}
            {state.result.seatsSold.toLocaleString('en-GB')} seats sold.
          </span>
        </p>
      )}
      {state.kind === 'error' && (
        <p className="mt-4 flex items-start gap-2 text-sm" role="alert">
          <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-status-cancelled" />
          {state.message}
        </p>
      )}
    </section>
  );
}

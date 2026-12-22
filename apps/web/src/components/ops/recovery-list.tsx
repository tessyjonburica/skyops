'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronRight, CloudLightning, LifeBuoy, Users, UserRound, DoorOpen } from 'lucide-react';
import type { BadDayResult, RecoveryPlanSummary } from '@/lib/api/types';
import { timeZoneOf } from '@/lib/airports';
import { crewSend, useCrewData } from '@/lib/crew-api';
import { ltz } from '@/lib/ops-format';
import { useOpsSocket } from '@/lib/ops-socket';
import { useSession } from '@/lib/session';
import { RoleGate } from '../role-gate';
import { PlanStatusBadge } from './plan-status';

/**
 * Recovery plans, newest first: what was disrupted, how many crew, passengers and gates each plan
 * touches, and a button that stages the seeded "bad day" for the demo.
 */
export function RecoveryList() {
  const session = useSession();
  const allowed = session?.user.role === 'OPS_CONTROLLER' || session?.user.role === 'ADMIN';
  const router = useRouter();
  const [plans, reload] = useCrewData<RecoveryPlanSummary[]>(
    allowed ? '/api/v1/recovery-plans' : null,
  );
  useOpsSocket(allowed ? reload : undefined);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  if (!allowed)
    return (
      <RoleGate role="OPS_CONTROLLER" title="Ops controllers only">
        Recovery plans are approved by ops controllers and admins.
      </RoleGate>
    );

  const runBadDay = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const r = await crewSend<BadDayResult>('/api/v1/disruptions/bad-day');
      if (r.planId) router.push(`/ops/recovery/${r.planId}`);
      else {
        setMessage('The bad day was staged, but no plan was needed.');
        reload();
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not stage the bad day.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto w-full max-w-6xl space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold">
            <LifeBuoy aria-hidden className="size-5" /> Disruption recovery
          </h1>
          <p className="text-sm text-ops-muted">
            When a flight is cancelled, diverted or badly delayed, SkyOps checks crew legality,
            passengers and gates in parallel and proposes one plan to approve.
          </p>
        </div>
        <button
          type="button"
          data-tour="bad-day"
          onClick={runBadDay}
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-lg border border-status-delayed/50 px-3 py-1.5 text-sm font-medium text-status-delayed hover:bg-status-delayed/10 disabled:opacity-50"
        >
          <CloudLightning aria-hidden className="size-4" />
          {busy ? 'Staging the bad day…' : 'Run the bad day'}
        </button>
      </div>
      {message && (
        <p role="status" className="text-sm text-ops-muted">
          {message}
        </p>
      )}

      {plans.kind === 'loading' && (
        <p role="status" className="text-ops-muted">
          Loading plans…
        </p>
      )}
      {plans.kind === 'error' && <p className="text-ops-muted">{plans.message}</p>}
      {plans.kind === 'ready' && plans.data.length === 0 && (
        <p className="rounded-xl border border-ops-border bg-ops-surface px-4 py-6 text-center text-sm text-ops-muted">
          No disruptions yet. Run the bad day to see a recovery plan built in under a second.
        </p>
      )}
      {plans.kind === 'ready' && plans.data.length > 0 && (
        <ul className="space-y-2">
          {plans.data.map((p) => (
            <li key={p.id}>
              <Link
                href={`/ops/recovery/${p.id}`}
                className="flex flex-wrap items-center gap-4 rounded-xl border border-ops-border bg-ops-surface px-4 py-3 hover:bg-white/5"
              >
                <PlanStatusBadge status={p.status} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {p.disruptions
                      .map(
                        (d) =>
                          `${d.flightNo} ${d.route} ${d.type === 'DELAY' ? `delayed ${d.minutes} min` : d.type === 'CANCEL' ? 'cancelled' : `diverted to ${d.divertTo}`}`,
                      )
                      .join(' · ')}
                  </p>
                  <p className="tabular text-xs text-ops-muted">
                    Raised {ltz(p.createdAt, timeZoneOf('LOS'))}
                  </p>
                </div>
                <Counts counts={p.counts} />
                <ChevronRight aria-hidden className="size-4 text-ops-muted" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

export function Counts({ counts }: { counts: RecoveryPlanSummary['counts'] }) {
  return (
    <span className="flex items-center gap-3 text-xs text-ops-muted">
      <span className="inline-flex items-center gap-1" title="Crew changes">
        <UserRound aria-hidden className="size-3.5" />
        {counts.crew} crew
      </span>
      <span className="inline-flex items-center gap-1" title="Passengers">
        <Users aria-hidden className="size-3.5" />
        {counts.passengers} passenger{counts.passengers === 1 ? '' : 's'}
      </span>
      <span className="inline-flex items-center gap-1" title="Gate changes">
        <DoorOpen aria-hidden className="size-3.5" />
        {counts.gates} gate{counts.gates === 1 ? '' : 's'}
      </span>
      {counts.unresolved > 0 && (
        <span className="font-medium text-status-delayed">{counts.unresolved} need a decision</span>
      )}
    </span>
  );
}

'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Lock,
  RefreshCw,
  Repeat,
  TriangleAlert,
  UsersRound,
} from 'lucide-react';
import { addDays } from '@skyops/domain';
import { API_URL } from '@/lib/api';
import type { ClockState, RosterDuty, RosterGrid, Swap } from '@/lib/api/types';
import { useCrewData } from '@/lib/crew-api';
import { hubDate, RANK_LABEL, type Rank } from '@/lib/crew-format';
import { formatDay } from '@/lib/format';
import { useSession } from '@/lib/session';
import { DutyPanel } from './duty-panel';
import { LegalityBadge } from './legality-badge';
import { OpenPairings } from './open-pairings';
import { RosterGridView } from './roster-grid';
import { SwapsList } from './swaps-list';

type Tab = 'roster' | 'open' | 'swaps';
const DAYS = 7;

/**
 * The crew scheduler's desk: a week of rosters with live legality, open pairings to fill, and
 * swap requests to approve. Everything is checked by the API's legality engine; the page only
 * shows its verdicts and reasons.
 */
export function CrewScheduler() {
  const session = useSession();
  const role = session?.user.role;
  const canView = role === 'CREW_SCHEDULER' || role === 'OPS_CONTROLLER' || role === 'ADMIN';
  const canEdit = role === 'CREW_SCHEDULER' || role === 'ADMIN';

  const [from, setFrom] = useState<string | null>(null);
  const [rank, setRank] = useState<Rank | 'ALL'>('ALL');
  const [tab, setTab] = useState<Tab>('roster');
  const [selected, setSelected] = useState<{ crewId: string; duty: RosterDuty } | null>(null);

  // Start on the business clock's "today" (the sim clock may be anywhere).
  useEffect(() => {
    fetch(`${API_URL}/api/v1/clock`, { cache: 'no-store' })
      .then(async (r) => (r.ok ? ((await r.json()) as ClockState) : null))
      .then((c) => setFrom(hubDate(c?.now ?? new Date().toISOString())))
      .catch(() => setFrom(hubDate(new Date())));
  }, []);

  const to = from ? addDays(from, DAYS - 1) : null;
  const rankQs = rank === 'ALL' ? '' : `&rank=${rank}`;
  const [grid, reloadGrid] = useCrewData<RosterGrid>(
    canView && from && to ? `/api/v1/roster?from=${from}&to=${to}${rankQs}` : null,
  );
  const [swaps, reloadSwaps] = useCrewData<Swap[]>(canView ? '/api/v1/roster/swaps' : null);
  const pending = swaps.kind === 'ready' ? swaps.data.filter((s) => s.status === 'PENDING') : [];

  const reloadAll = () => {
    reloadGrid();
    reloadSwaps();
  };

  if (!canView) {
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
        <section className="rounded-2xl border border-ops-border bg-ops-surface p-6">
          <p className="flex items-center gap-2 font-medium">
            <Lock aria-hidden className="size-4" /> Crew schedulers only
          </p>
          <p className="mt-1 text-sm text-ops-muted">
            Sign in with the demo crew scheduler account to build rosters and approve swaps. Ops
            controllers can look but not change.
          </p>
          <Link
            href="/login"
            className="mt-4 inline-block rounded-xl bg-brand-sky px-4 py-2 text-sm font-semibold text-white"
          >
            Sign in
          </Link>
        </section>
      </main>
    );
  }

  const summary = grid.kind === 'ready' ? grid.data.summary : null;
  const selectedCrew =
    selected && grid.kind === 'ready'
      ? grid.data.crew.find((c) => c.crew.id === selected.crewId)
      : undefined;

  return (
    <main className="flex-1 space-y-5 p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Crew roster</h1>
          <p className="mt-1 text-sm text-ops-muted">
            Every duty is checked live against FAA Part 117 (simplified) for pilots and the cabin
            crew placeholder set. Select a duty to see the exact rule and numbers.
          </p>
        </div>
        {from && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Previous week"
              onClick={() => setFrom(addDays(from, -DAYS))}
              className="rounded-lg p-2 ring-1 ring-ops-border hover:bg-ops-surface"
            >
              <ChevronLeft aria-hidden className="size-4" />
            </button>
            <span className="tabular inline-flex items-center gap-2 text-sm">
              <CalendarDays aria-hidden className="size-4 text-ops-muted" />
              {formatDay(from)} – {formatDay(to ?? from)}
            </span>
            <button
              type="button"
              aria-label="Next week"
              onClick={() => setFrom(addDays(from, DAYS))}
              className="rounded-lg p-2 ring-1 ring-ops-border hover:bg-ops-surface"
            >
              <ChevronRight aria-hidden className="size-4" />
            </button>
            <button
              type="button"
              onClick={reloadAll}
              className="ml-2 inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm ring-1 ring-ops-border hover:bg-ops-surface"
            >
              <RefreshCw
                aria-hidden
                className={`size-4 ${grid.kind === 'ready' && grid.refreshing ? 'animate-spin' : ''}`}
              />
              Refresh
            </button>
          </div>
        )}
      </div>

      <section aria-label="Roster summary" className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Crew legal this week" value={summary?.legal} badge="LEGAL" />
        <Kpi label="With a warning" value={summary?.warning} badge="WARNING" />
        <Kpi label="With an illegal duty" value={summary?.illegal} badge="ILLEGAL" />
        <Kpi
          label="Open positions"
          value={summary?.openPositions}
          icon={<UsersRound aria-hidden className="size-4 text-brand-sky" />}
        />
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ops-border">
        <div role="tablist" className="flex gap-1">
          <TabButton active={tab === 'roster'} onClick={() => setTab('roster')}>
            Roster
          </TabButton>
          <TabButton active={tab === 'open'} onClick={() => setTab('open')}>
            Open pairings
          </TabButton>
          <TabButton active={tab === 'swaps'} onClick={() => setTab('swaps')}>
            <Repeat aria-hidden className="size-4" /> Swaps
            {pending.length > 0 && (
              <span className="tabular rounded-full bg-brand-sunrise px-1.5 text-xs font-semibold text-ops-bg">
                {pending.length}
              </span>
            )}
          </TabButton>
        </div>
        {tab !== 'swaps' && (
          <label className="mb-2 flex items-center gap-2 text-sm text-ops-muted">
            Rank
            <select
              value={rank}
              onChange={(e) => setRank(e.target.value as Rank | 'ALL')}
              className="rounded-lg bg-ops-surface px-2 py-1 text-ops-text ring-1 ring-ops-border"
            >
              <option value="ALL">All ranks</option>
              {(Object.keys(RANK_LABEL) as Rank[]).map((r) => (
                <option key={r} value={r}>
                  {RANK_LABEL[r]}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {tab === 'roster' && (
        <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
          <div className="min-w-0">
            {grid.kind === 'loading' && <GridSkeleton />}
            {grid.kind === 'error' && <ErrorBox message={grid.message} onRetry={reloadGrid} />}
            {grid.kind === 'ready' && from && (
              <RosterGridView
                grid={grid.data}
                from={from}
                days={DAYS}
                selectedId={selected?.duty.assignmentId ?? null}
                onSelect={(crewId, duty) => setSelected({ crewId, duty })}
              />
            )}
          </div>
          <aside aria-label="Duty details">
            {selected && selectedCrew ? (
              <DutyPanel
                crew={selectedCrew}
                duty={
                  selectedCrew.duties.find((d) => d.assignmentId === selected.duty.assignmentId) ??
                  selected.duty
                }
                canEdit={canEdit}
                onClose={() => setSelected(null)}
                onChanged={() => {
                  reloadAll();
                }}
                onRemoved={() => {
                  setSelected(null);
                  reloadAll();
                }}
              />
            ) : (
              <div className="rounded-xl border border-dashed border-ops-border p-6 text-sm text-ops-muted">
                Select a duty on the roster to see why it is legal or not, try a what-if delay,
                request a swap or take it off the roster.
              </div>
            )}
          </aside>
        </div>
      )}

      {tab === 'open' && from && to && (
        <OpenPairings from={from} to={to} rank={rank} canEdit={canEdit} onAssigned={reloadAll} />
      )}

      {tab === 'swaps' && (
        <SwapsList state={swaps} canEdit={canEdit} onDecided={reloadAll} onRetry={reloadSwaps} />
      )}
    </main>
  );
}

function Kpi({
  label,
  value,
  badge,
  icon,
}: {
  label: string;
  value: number | undefined;
  badge?: 'LEGAL' | 'WARNING' | 'ILLEGAL';
  icon?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-ops-border bg-ops-surface p-4">
      <p className="flex items-center justify-between gap-2 text-xs text-ops-muted">
        {label}
        {badge ? <LegalityBadge verdict={badge} compact /> : icon}
      </p>
      <p className="tabular mt-2 text-2xl">{value ?? '—'}</p>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-4 py-2 text-sm ${
        active
          ? 'border-brand-sky font-semibold text-ops-text'
          : 'border-transparent text-ops-muted hover:text-ops-text'
      }`}
    >
      {children}
    </button>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-status-cancelled/40 bg-status-cancelled/10 p-4 text-sm"
    >
      <p className="flex items-center gap-2">
        <TriangleAlert aria-hidden className="size-4 text-status-cancelled" /> {message}
      </p>
      <button type="button" onClick={onRetry} className="mt-2 text-brand-sky hover:underline">
        Try again
      </button>
    </div>
  );
}

function GridSkeleton() {
  return (
    <div aria-busy="true" className="space-y-2">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="h-12 animate-pulse rounded-lg bg-ops-surface" />
      ))}
    </div>
  );
}

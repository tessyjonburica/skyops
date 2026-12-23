'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Armchair,
  Ban,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock3,
  ClipboardList,
  Hourglass,
  Info,
  Loader2,
  OctagonAlert,
  Radio,
  Timer,
  TriangleAlert,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { addDays, localDate, type LegStatus } from '@skyops/domain';
import type { OpsAlert, OpsKpis, OpsLeg, RecoveryPlanSummary } from '@/lib/api/types';
import { useBusinessNow } from '@/lib/business-clock';
import { useCrewData as useStaffData } from '@/lib/crew-api';
import { formatDay } from '@/lib/format';
import { HUB_TZ, pct } from '@/lib/ops-format';
import { useOpsSocket } from '@/lib/ops-socket';
import { useSession } from '@/lib/session';
import { PageGuide } from '../page-guide';
import { RoleGate } from '../role-gate';
import { FeedToggle } from './feed-toggle';
import { FlightBoard } from './flight-board';
import { LegDrawer } from './leg-drawer';
import { Sheet } from '../sheet';
import { OpsMapLazy } from './ops-map-lazy';

const REFRESH_MS = 30_000;

/**
 * The ops control centre: alert rail on top, KPI strip, live map on the left, flight board on
 * the right, and a drawer for the selected flight. Filters and selection live in the URL.
 * Socket.IO pushes positions and tells the page when flights, gates or crew change.
 */
export function OpsCentre() {
  const session = useSession();
  const role = session?.user.role;
  const allowed = role === 'OPS_CONTROLLER' || role === 'ADMIN';
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const now = useBusinessNow(15_000);
  const today = now ? localDate(now, HUB_TZ) : null;
  const date = params.get('date') ?? today;
  const statuses = (params.get('status')?.split(',').filter(Boolean) ?? []) as LegStatus[];
  const query = params.get('q') ?? '';
  const selectedId = params.get('leg');

  const setParams = useCallback(
    (changes: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(changes)) {
        if (v === null || v === '') next.delete(k);
        else next.set(k, v);
      }
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    },
    [params, pathname, router],
  );

  const base = allowed && date ? `?date=${date}` : null;
  const [board, reloadBoard] = useStaffData<OpsLeg[]>(base && `/api/v1/ops/legs${base}`);
  const [kpis, reloadKpis] = useStaffData<OpsKpis>(base && `/api/v1/ops/kpis${base}`);
  const [alerts, reloadAlerts] = useStaffData<OpsAlert[]>(base && `/api/v1/ops/alerts${base}`);
  const [waiting, reloadWaiting] = useStaffData<RecoveryPlanSummary[]>(
    allowed ? '/api/v1/recovery-plans?status=PROPOSED' : null,
  );
  const reloadAll = useCallback(() => {
    reloadBoard();
    reloadKpis();
    reloadAlerts();
    reloadWaiting();
  }, [reloadBoard, reloadKpis, reloadAlerts, reloadWaiting]);

  // Changes pushed over the socket arrive in bursts (a delay knocks on); refetch once.
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onChange = useCallback(() => {
    if (pending.current) clearTimeout(pending.current);
    pending.current = setTimeout(reloadAll, 600);
  }, [reloadAll]);
  const { positions, state } = useOpsSocket(allowed ? onChange : undefined);

  useEffect(() => {
    const t = setInterval(reloadAll, REFRESH_MS);
    return () => clearInterval(t);
  }, [reloadAll]);

  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const legs = useMemo(() => (board.kind === 'ready' ? board.data : []), [board]);
  const selected = legs.find((l) => l.id === selectedId) ?? null;

  if (!allowed) {
    return (
      <RoleGate role="OPS_CONTROLLER" title="Ops controllers only">
        The control centre is for ops controllers and admins.
      </RoleGate>
    );
  }
  if (!date || board.kind === 'loading') {
    return (
      <div
        className="flex flex-1 flex-col items-center justify-center gap-3 p-10 text-ops-muted"
        role="status"
      >
        <Loader2 aria-hidden className="size-6 animate-spin" />
        <p>Ops centre starting up…</p>
        <p className="max-w-sm text-center text-xs">
          The free servers sleep when nobody uses them; the first load can take about a minute.
        </p>
      </div>
    );
  }
  if (board.kind === 'error') {
    return (
      <Notice>
        {board.message}{' '}
        <button type="button" className="underline" onClick={reloadAll}>
          Try again
        </button>
      </Notice>
    );
  }

  const feed = positions?.feed;
  return (
    <main className="flex min-h-0 flex-1 flex-col gap-3 p-4">
      <h1 className="sr-only">Control centre</h1>
      <PageGuide name="ops" />
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1" role="group" aria-label="Day of operations">
          <button
            type="button"
            aria-label="Previous day"
            className="rounded-lg p-2 ring-1 ring-ops-border hover:bg-white/10"
            onClick={() => setParams({ date: addDays(date, -1), leg: null })}
          >
            <ChevronLeft aria-hidden className="size-4" />
          </button>
          <span className="tabular inline-flex items-center gap-1.5 px-2 text-sm">
            <CalendarDays aria-hidden className="size-4 text-ops-muted" />
            {formatDay(date)}{' '}
            {date === today && <span className="text-xs text-ops-muted">(today)</span>}
          </span>
          <button
            type="button"
            aria-label="Next day"
            className="rounded-lg p-2 ring-1 ring-ops-border hover:bg-white/10"
            onClick={() => setParams({ date: addDays(date, 1), leg: null })}
          >
            <ChevronRight aria-hidden className="size-4" />
          </button>
          {date !== today && today && (
            <button
              type="button"
              className="ml-1 text-xs text-ops-accent hover:underline"
              onClick={() => setParams({ date: null, leg: null })}
            >
              Today
            </button>
          )}
        </div>
        <FeedToggle />
        <FeedLine state={state} feed={feed} />
      </div>

      {waiting.kind === 'ready' && waiting.data.length > 0 && (
        <Link
          href={
            waiting.data.length === 1 ? `/ops/recovery/${waiting.data[0]!.id}` : '/ops/recovery'
          }
          className="flex items-center gap-2 rounded-xl border border-status-delayed/50 bg-status-delayed/10 px-4 py-2 text-sm font-medium text-status-delayed hover:bg-status-delayed/20"
        >
          <ClipboardList aria-hidden className="size-4" />
          {waiting.data.length === 1
            ? 'A recovery plan is waiting for review'
            : `${waiting.data.length} recovery plans are waiting for review`}
          <ChevronRight aria-hidden className="ml-auto size-4" />
        </Link>
      )}
      <AlertRail
        alerts={alerts.kind === 'ready' ? alerts.data : []}
        onSelect={(legId) => setParams({ leg: legId })}
      />
      {kpis.kind === 'ready' && <KpiStrip k={kpis.data} />}

      <div
        className={`grid gap-3 *:min-w-0 xl:h-[72vh] xl:min-h-[32rem] ${selected ? 'xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)_22rem]' : 'xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]'}`}
      >
        <section
          aria-label="Live map"
          className="relative h-80 overflow-hidden md:h-[28rem] xl:h-full rounded-xl border border-ops-border bg-ops-surface"
        >
          <OpsMapLazy
            positions={positions?.positions ?? []}
            selectedLegId={selectedId}
            onSelectLeg={(legId) => setParams({ leg: legId })}
          />
          <MapLegend />
        </section>
        <section
          data-tour="flight-board"
          aria-label="Flight board"
          className="overflow-hidden rounded-xl border border-ops-border bg-ops-surface xl:h-full"
        >
          <FlightBoard
            legs={legs}
            selectedId={selectedId}
            onSelect={(id) => setParams({ leg: id })}
            statuses={statuses}
            onStatuses={(s) => setParams({ status: s.join(',') || null })}
            query={query}
            onQuery={(q) => setParams({ q })}
          />
        </section>
        {selected && (
          <Sheet onClose={() => setParams({ leg: null })} className="xl:h-full">
            <LegDrawer
              key={selected.id}
              leg={selected}
              onClose={() => setParams({ leg: null })}
              onChanged={(message) => {
                setToast(message);
                reloadAll();
              }}
            />
          </Sheet>
        )}
      </div>
      {toast && (
        <p
          role="status"
          className="fixed bottom-4 right-4 z-30 max-w-sm rounded-lg border border-ops-border bg-ops-surface px-4 py-3 text-sm shadow-xl"
        >
          {toast}
        </p>
      )}
    </main>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="m-6 rounded-xl border border-ops-border bg-ops-surface p-6 text-ops-muted">
      {children}
    </p>
  );
}

function FeedLine({ state, feed }: { state: string; feed: OpsMapFeed | undefined }) {
  if (state !== 'live') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-ops-muted">
        <Loader2 aria-hidden className="size-3.5 animate-spin" /> Connecting to the live feed…
      </span>
    );
  }
  if (!feed) return null;
  const replay = feed.source === 'replay';
  const fellBack = feed.mode === 'live' && replay;
  return (
    <span
      role={fellBack ? 'alert' : undefined}
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs ring-1 ${
        fellBack ? 'text-status-delayed ring-status-delayed/40' : 'text-ops-muted ring-ops-border'
      }`}
    >
      <Radio aria-hidden className="size-3.5" />
      {feed.source === 'opensky'
        ? `${feed.aircraft} real aircraft around Lagos, live from OpenSky`
        : `Other aircraft are ${feed.replaySynthetic ? 'made-up samples' : 'a recording'}`}
      {fellBack && ` · ${feed.lastError ?? 'OpenSky unavailable'}`}
    </span>
  );
}

type OpsMapFeed = NonNullable<ReturnType<typeof useOpsSocket>['positions']>['feed'];

function MapLegend() {
  return (
    <ul className="pointer-events-none absolute bottom-2 left-2 z-10 space-y-0.5 rounded-lg bg-ops-bg/80 px-2 py-1.5 text-xs text-ops-muted max-sm:space-y-0">
      <li>
        <span aria-hidden className="mr-1 inline-block size-2 rounded-full bg-brand-sunrise" />
        SkyOps flight
      </li>
      <li>
        <span aria-hidden className="mr-1 inline-block size-2 rounded-full bg-status-airborne" />
        Other aircraft, live
      </li>
      <li>
        <span aria-hidden className="mr-1 inline-block size-2 rounded-full bg-ops-muted" />
        Other aircraft, recorded
      </li>
    </ul>
  );
}

function KpiStrip({ k }: { k: OpsKpis }) {
  const items: Array<{
    icon: LucideIcon;
    label: string;
    value: string;
    tone?: string;
    hint: string;
  }> = [
    {
      icon: Clock3,
      label: 'On time',
      value: pct(k.onTimePct),
      hint: `Left within 15 min of plan. ${k.departed} of ${k.flights} have left.`,
    },
    {
      icon: Hourglass,
      label: 'Delayed today',
      hint: 'Flights leaving late',
      value: String(k.delayed),
      tone: k.delayed ? 'text-status-delayed' : undefined,
    },
    {
      icon: Ban,
      label: 'Cancelled today',
      hint: 'Flights that will not go',
      value: String(k.cancelled),
      tone: k.cancelled ? 'text-status-cancelled' : undefined,
    },
    {
      icon: Timer,
      label: 'Average delay',
      value: k.delayed ? `${k.avgDelayMin} min` : '—',
      hint: 'Across the delayed flights',
    },
    {
      icon: Armchair,
      label: 'Seats filled',
      value: pct(k.loadFactorPct),
      hint: 'The load factor',
    },
    {
      icon: Users,
      label: 'Passengers affected',
      hint: 'On a late or cancelled flight',
      value: String(k.passengersAffected),
      tone: k.passengersAffected ? 'text-status-delayed' : undefined,
    },
  ];
  return (
    <section
      aria-label="Key figures"
      data-tone="ops"
      className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-ops-border bg-ops-border md:grid-cols-3 xl:grid-cols-6"
    >
      {items.map((i) => (
        <div key={i.label} className="bg-ops-surface px-4 py-3">
          <p className="flex items-center gap-2 text-sm">
            <i.icon aria-hidden className="size-4 shrink-0 text-role" />
            {i.label}
          </p>
          <p className={`figure mt-0.5 text-3xl ${i.tone ?? ''}`}>{i.value}</p>
          <p className="mt-1 text-xs text-ops-muted">{i.hint}</p>
        </div>
      ))}
    </section>
  );
}

const SEVERITY: Record<string, { icon: LucideIcon; className: string; label: string }> = {
  critical: {
    icon: OctagonAlert,
    className: 'border-status-cancelled/50 text-status-cancelled',
    label: 'Critical',
  },
  warning: {
    icon: TriangleAlert,
    className: 'border-status-delayed/50 text-status-delayed',
    label: 'Warning',
  },
  info: { icon: Info, className: 'border-ops-border text-ops-muted', label: 'Info' },
};

function AlertRail({
  alerts,
  onSelect,
}: {
  alerts: OpsAlert[];
  onSelect: (legId: string) => void;
}) {
  if (alerts.length === 0) {
    return (
      <p className="flex items-center gap-2 rounded-xl border border-ops-border bg-ops-surface px-4 py-2 text-sm text-ops-muted">
        <CircleAlert aria-hidden className="size-4" /> No alerts. Every flight has an aircraft, a
        gate, legal crew and its turnaround.
      </p>
    );
  }
  return (
    <section
      aria-label={`Alerts (${alerts.length})`}
      className="relative flex gap-2 overflow-x-auto pb-1"
    >
      {alerts.map((a) => {
        const s = SEVERITY[a.severity] ?? SEVERITY.info!;
        const Icon = s.icon;
        return (
          <button
            key={a.id}
            type="button"
            onClick={() => onSelect(a.legId)}
            className={`w-64 shrink-0 rounded-xl border bg-ops-surface px-3 py-2 text-left hover:bg-white/5 ${s.className}`}
          >
            <span className="flex items-center gap-1.5 text-sm font-semibold">
              <Icon aria-hidden className="size-4" />
              <span className="sr-only">{s.label}: </span>
              <span className="tabular">{a.title}</span>
            </span>
            <span className="mt-0.5 line-clamp-2 block text-xs text-ops-muted">{a.detail}</span>
          </button>
        );
      })}
    </section>
  );
}

'use client';

import { useCallback, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { OctagonAlert, Wand2 } from 'lucide-react';
import { localDate, type LegStatus } from '@skyops/domain';
import type { GateAutoAssignResult, GatePlan, GateSlot } from '@/lib/api/types';
import { useBusinessNow } from '@/lib/business-clock';
import { cityOf, timeZoneOf } from '@/lib/airports';
import { crewSend as staffSend, useCrewData as useStaffData } from '@/lib/crew-api';
import { formatDay } from '@/lib/format';
import { HUB_TZ, lt } from '@/lib/ops-format';
import { useNowInView } from '@/lib/use-now-in-view';
import { useOpsSocket } from '@/lib/ops-socket';
import { useSession } from '@/lib/session';
import { PageGuide } from '../page-guide';
import { RoleGate } from '../role-gate';
import { AxisHeader, dayAxis, RowBackdrop } from './timeline';

const AIRPORTS = ['LOS', 'ABV', 'PHC', 'KAN', 'ENU', 'ACC', 'DXB'];
const LABEL_W = '7rem';
const LEFT: LegStatus[] = ['DEPARTED', 'AIRBORNE', 'DIVERTED', 'LANDED', 'ARRIVED'];

/**
 * Gate timeline for one airport and day: each gate's flights from on-stand to departure,
 * conflicts (overlap inside the 15-minute buffer, wide-body on a narrow gate) outlined red,
 * flights without a gate listed, and auto-assign.
 */
export function GateBoard() {
  const session = useSession();
  const allowed = session?.user.role === 'OPS_CONTROLLER' || session?.user.role === 'ADMIN';
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const now = useBusinessNow(30_000);
  const airport = params.get('airport') ?? 'LOS';
  const date = params.get('date') ?? (now ? localDate(now, HUB_TZ) : null);
  const [plan, reload] = useStaffData<GatePlan>(
    allowed && date ? `/api/v1/ops/gates?airport=${airport}&date=${date}` : null,
  );
  useOpsSocket(allowed ? reload : undefined);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const set = useCallback(
    (k: string, v: string) => {
      const next = new URLSearchParams(params.toString());
      next.set(k, v);
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    },
    [params, pathname, router],
  );

  const nowLeft = now && date ? dayAxis(date, timeZoneOf(airport)).x(now) : null;
  const scroller = useNowInView(nowLeft);

  if (!allowed)
    return (
      <RoleGate role="OPS_CONTROLLER" title="Ops controllers only">
        Gates are planned by ops controllers and admins.
      </RoleGate>
    );
  if (plan.kind === 'loading' || !date)
    return (
      <p className="m-6 text-ops-muted" role="status">
        Loading gates…
      </p>
    );
  if (plan.kind === 'error') return <p className="m-6 text-ops-muted">{plan.message}</p>;

  const p = plan.data;
  const axis = dayAxis(date, p.timeZone);
  const issueLegs = new Set(p.issues.flatMap((i) => [i.legId, i.otherLegId ?? '']));
  const autoAssign = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const [r] = await staffSend<GateAutoAssignResult[]>(
        `/api/v1/ops/gates/auto-assign?date=${date}&airport=${airport}`,
      );
      setMessage(
        r
          ? `${r.changed} flight${r.changed === 1 ? '' : 's'} given a gate${r.unassigned.length ? `; ${r.unassigned.length} could not fit` : ''}.`
          : 'Nothing to do.',
      );
      reload();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Auto-assign failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="flex-1 space-y-4 p-4">
      <PageGuide name="gates" />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="display mr-2 text-2xl">Gates</h1>
        <label className="text-xs text-ops-muted">
          Airport
          <select
            value={airport}
            onChange={(e) => set('airport', e.target.value)}
            className="tabular ml-2 rounded-lg border border-ops-border bg-ops-bg px-2 py-2 text-sm text-ops-text"
          >
            {AIRPORTS.map((a) => (
              <option key={a} value={a}>
                {cityOf(a)} ({a})
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-ops-muted">
          Day
          <input
            type="date"
            value={date}
            onChange={(e) => e.target.value && set('date', e.target.value)}
            className="tabular ml-2 rounded-lg border border-ops-border bg-ops-bg px-2 py-2 text-sm text-ops-text [color-scheme:dark]"
          />
        </label>
        <span className="text-sm text-ops-muted">{formatDay(date)}</span>
        <button
          type="button"
          disabled={busy}
          onClick={() => void autoAssign()}
          className="btn btn-primary ml-auto px-4 py-2 max-sm:w-full"
        >
          <Wand2 aria-hidden className="size-4" /> {busy ? 'Assigning…' : 'Auto-assign gates'}
        </button>
      </div>
      {message && (
        <p role="status" className="text-sm text-ops-muted">
          {message}
        </p>
      )}

      {p.issues.length > 0 && (
        <ul
          aria-label="Gate conflicts"
          className="space-y-1 rounded-xl border border-status-cancelled/40 bg-status-cancelled/10 p-3 text-sm"
        >
          {p.issues.map((i) => (
            <li
              key={`${i.kind}:${i.legId}:${i.otherLegId ?? ''}`}
              className="flex items-center gap-2 text-status-cancelled"
            >
              <OctagonAlert aria-hidden className="size-4 shrink-0" /> {i.message}
            </li>
          ))}
        </ul>
      )}

      <section
        ref={scroller}
        aria-label={`Gates at ${airport}`}
        className="overflow-x-auto rounded-xl border border-ops-border bg-ops-surface p-2"
      >
        <div className="min-w-[84rem] lg:min-w-[56rem]">
          <AxisHeader ticks={axis.ticks} labelWidth={LABEL_W} />
          {p.gates.length === 0 && (
            <p className="p-4 text-sm text-ops-muted">{airport} has no gates in the data.</p>
          )}
          {p.gates.map((g) => (
            <div
              key={g.code}
              className="grid border-t border-ops-border"
              style={{ gridTemplateColumns: `${LABEL_W} 1fr` }}
            >
              <div className="tabular sticky left-0 z-20 bg-ops-surface px-2 py-2 text-sm">
                {g.code}
                <span className="block text-[10px] text-ops-muted">
                  {g.size === 'WIDE_BODY' ? 'Wide-body' : 'Narrow-body'}
                  {!g.isActive && ' · closed'}
                </span>
              </div>
              <div className="relative h-12">
                <RowBackdrop ticks={axis.ticks} nowLeft={nowLeft} />
                {g.slots.map((s) => (
                  <SlotBar
                    key={s.legId}
                    s={s}
                    x={axis.x}
                    tz={p.timeZone}
                    conflict={issueLegs.has(s.legId)}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section
        aria-label="Flights without a gate"
        className="rounded-xl border border-ops-border bg-ops-surface p-4"
      >
        <h2 className="text-sm font-semibold">Without a gate ({p.unassigned.length})</h2>
        {p.unassigned.length === 0 ? (
          <p className="mt-1 text-sm text-ops-muted">Every departure from {airport} has a gate.</p>
        ) : (
          <ul className="tabular mt-2 flex flex-wrap gap-2 text-sm">
            {p.unassigned.map((s) => (
              <li key={s.legId} className="rounded-lg border border-ops-border px-2 py-1">
                {s.flightNo} → {s.destination} · {lt(s.to, p.timeZone)} LT · {s.aircraftType}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

function SlotBar({
  s,
  x,
  tz,
  conflict,
}: {
  s: GateSlot;
  x: (iso: string) => number;
  tz: string;
  conflict: boolean;
}) {
  const left = x(s.from);
  const width = Math.max(0.8, x(s.to) - left);
  const gone = LEFT.includes(s.status as LegStatus);
  return (
    <div
      title={`${s.flightNo} to ${s.destination} · ${s.tail ?? 'no tail'} · on stand ${lt(s.from, tz)}–${lt(s.to, tz)} LT${conflict ? ' · CONFLICT' : ''}`}
      className={`tabular absolute inset-y-2 z-0 overflow-hidden whitespace-nowrap rounded px-1 text-[11px] leading-8 ${
        conflict
          ? 'border-2 border-status-cancelled bg-status-cancelled/25'
          : gone
            ? 'bg-ops-muted/25 text-ops-muted'
            : 'bg-brand-sky/60'
      }`}
      style={{ left: `${left}%`, width: `${width}%` }}
    >
      {conflict && <span className="sr-only">Conflict: </span>}
      {s.flightNo}
    </div>
  );
}

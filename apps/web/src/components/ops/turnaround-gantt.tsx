'use client';

import { useCallback } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { TriangleAlert } from 'lucide-react';
import { localDate, type LegStatus } from '@skyops/domain';
import { legStatusStyle } from '@skyops/ui/tokens';
import type { AircraftDay, TurnaroundBoard } from '@/lib/api/types';
import { useBusinessNow } from '@/lib/business-clock';
import { useCrewData as useStaffData } from '@/lib/crew-api';
import { formatDay } from '@/lib/format';
import { HUB_TZ, lt } from '@/lib/ops-format';
import { useNowInView } from '@/lib/use-now-in-view';
import { useOpsSocket } from '@/lib/ops-socket';
import { useSession } from '@/lib/session';
import { PageGuide } from '../page-guide';
import { RoleGate } from '../role-gate';
import { AxisHeader, dayAxis, RowBackdrop } from './timeline';

const LABEL_W = '7.5rem';
const TASK_ORDER = ['DEBOARD', 'CLEAN', 'CATER', 'FUEL', 'BOARD'];

/**
 * Turnaround Gantt: one row per aircraft. Flights are bars coloured by status, with the status
 * written beside every bar that is no longer just scheduled; between them, the turnaround tasks (deboard, clean, cater, fuel, board) as thin
 * bars, amber when they overrun. Tick marks are departures, which move with delays; the amber
 * line is the business clock.
 */
export function TurnaroundGantt() {
  const session = useSession();
  const allowed = session?.user.role === 'OPS_CONTROLLER' || session?.user.role === 'ADMIN';
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const now = useBusinessNow(10_000);
  const date = params.get('date') ?? (now ? localDate(now, HUB_TZ) : null);
  const [board, reload] = useStaffData<TurnaroundBoard>(
    allowed && date ? `/api/v1/ops/turnarounds?date=${date}` : null,
  );
  useOpsSocket(allowed ? reload : undefined);

  const setDate = useCallback(
    (d: string) => {
      const next = new URLSearchParams(params.toString());
      next.set('date', d);
      router.replace(`${pathname}?${next.toString()}`, { scroll: false });
    },
    [params, pathname, router],
  );

  const nowLeft = now && date ? dayAxis(date, HUB_TZ, 28).x(now) : null;
  const scroller = useNowInView(nowLeft);

  if (!allowed)
    return (
      <RoleGate role="OPS_CONTROLLER" title="Ops controllers only">
        Turnarounds are watched by ops controllers and admins.
      </RoleGate>
    );
  if (board.kind === 'loading' || !date)
    return (
      <p className="m-6 text-ops-muted" role="status">
        Loading turnarounds…
      </p>
    );
  if (board.kind === 'error') return <p className="m-6 text-ops-muted">{board.message}</p>;

  const axis = dayAxis(date, HUB_TZ, 28);
  const shortTurns = board.data.aircraft.flatMap((a) => a.turnarounds.filter((t) => t.short));

  return (
    <main className="flex-1 space-y-4 p-4">
      <PageGuide name="turnarounds" />
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="display mr-2 text-2xl">Turnarounds</h1>
        <label className="text-xs text-ops-muted">
          Day
          <input
            type="date"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
            className="tabular ml-2 rounded-lg border border-ops-border bg-ops-bg px-2 py-2 text-sm text-ops-text [color-scheme:dark]"
          />
        </label>
        <span className="text-sm text-ops-muted">
          {formatDay(date)} · times in Lagos local and UTC
        </span>
        {shortTurns.length > 0 && (
          <span className="inline-flex items-center gap-1 text-sm text-status-delayed">
            <TriangleAlert aria-hidden className="size-4" /> {shortTurns.length} short turnaround
            {shortTurns.length > 1 ? 's' : ''}
          </span>
        )}
      </div>

      <section
        ref={scroller}
        aria-label="Aircraft rotations"
        className="overflow-x-auto rounded-xl border border-ops-border bg-ops-surface p-2"
      >
        <div className="min-w-[84rem] lg:min-w-[56rem]">
          <AxisHeader ticks={axis.ticks} labelWidth={LABEL_W} />
          {board.data.aircraft.length === 0 && (
            <p className="p-4 text-sm text-ops-muted">No aircraft fly this day.</p>
          )}
          {board.data.aircraft.map((a) => (
            <AircraftRow key={a.tail} a={a} x={axis.x} ticks={axis.ticks} nowLeft={nowLeft} />
          ))}
        </div>
      </section>
      <Key />
    </main>
  );
}

/** What each bar and line on the chart means. */
function Key() {
  const items: Array<[swatch: string, text: string]> = [
    ['h-4 w-8 rounded bg-status-scheduled', 'A flight still to come'],
    ['h-4 w-8 rounded bg-status-airborne', 'Boarding or in the air'],
    ['h-4 w-8 rounded bg-status-ontime', 'Landed'],
    ['h-1.5 w-8 rounded-sm bg-status-airborne/80', 'Ground work, expected'],
    ['h-1.5 w-8 rounded-sm bg-status-ontime', 'Ground work, done'],
    ['h-1.5 w-8 rounded-sm bg-status-delayed', 'Ground work running over'],
    ['h-4 w-0.5 bg-brand-sunrise', 'Now'],
    ['h-4 w-0.5 bg-ops-text', 'Departure time'],
  ];
  return (
    <ul aria-label="Chart key" className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-ops-muted">
      {items.map(([swatch, text]) => (
        <li key={text} className="flex items-center gap-2">
          <span aria-hidden className={`shrink-0 ${swatch}`} /> {text}
        </li>
      ))}
    </ul>
  );
}

function AircraftRow({
  a,
  x,
  ticks,
  nowLeft,
}: {
  a: AircraftDay;
  x: (iso: string) => number;
  ticks: Array<{ left: number }>;
  nowLeft: number | null;
}) {
  return (
    <div
      className="grid border-t border-ops-border"
      style={{ gridTemplateColumns: `${LABEL_W} 1fr` }}
    >
      <div className="tabular sticky left-0 z-20 bg-ops-surface px-2 py-2 text-sm">
        {a.tail}
        <span className="block text-[10px] text-ops-muted">{a.aircraftType}</span>
      </div>
      <div className="relative h-16">
        <RowBackdrop ticks={ticks} nowLeft={nowLeft} />
        {a.legs.map((l) => {
          const style = legStatusStyle[l.status as LegStatus];
          const left = x(l.dep);
          const width = Math.max(0.6, x(l.arr) - left);
          return (
            <div key={l.legId}>
              <div
                title={`${l.flightNo} ${l.origin}–${l.destination} · ${style.label} · dep ${lt(l.dep, HUB_TZ)} LT${l.delayMin ? ` (+${l.delayMin})` : ''}`}
                className="tabular absolute top-1 z-[1] h-6 overflow-hidden whitespace-nowrap rounded px-1 text-[10px] leading-6 text-ops-bg"
                style={{ left: `${left}%`, width: `${width}%`, backgroundColor: style.color }}
              >
                {l.flightNo}
              </div>
              {l.status !== 'SCHEDULED' && (
                <span
                  className="absolute top-1 pl-1.5 text-[11px] leading-6 font-medium whitespace-nowrap"
                  style={{ left: `${left + width}%`, color: style.color }}
                >
                  {style.label}
                </span>
              )}
              {/* Scheduled departure (thin) vs current departure (white tick). */}
              <div
                aria-hidden
                className="absolute top-0 h-8 w-px bg-ops-muted/60"
                style={{ left: `${x(l.std)}%` }}
              />
              <div
                aria-hidden
                className="absolute top-0 z-[2] h-8 w-0.5 bg-ops-text"
                style={{ left: `${left}%` }}
              />
            </div>
          );
        })}
        {a.turnarounds.map((t) => (
          <div key={t.outbound.legId}>
            {t.tasks
              .slice()
              .sort((p, q) => TASK_ORDER.indexOf(p.task) - TASK_ORDER.indexOf(q.task))
              .map((task) => {
                const row = TASK_ORDER.indexOf(task.task);
                const top = 34 + row * 5;
                return (
                  <div key={task.task}>
                    <div
                      aria-hidden
                      className="absolute h-1 rounded-sm border border-ops-muted/40"
                      style={{
                        top,
                        left: `${x(task.plannedStart)}%`,
                        width: `${Math.max(0.3, x(task.plannedEnd) - x(task.plannedStart))}%`,
                      }}
                    />
                    <div
                      title={`${t.outbound.flightNo} ${task.task.toLowerCase()} ${lt(task.estStart, HUB_TZ)}–${lt(task.estEnd, HUB_TZ)} LT${task.overrun ? ' · overrun' : ''}`}
                      className={`absolute h-1 rounded-sm ${task.overrun ? 'bg-status-delayed' : task.actualEnd ? 'bg-status-ontime' : 'bg-status-airborne/80'}`}
                      style={{
                        top,
                        left: `${x(task.estStart)}%`,
                        width: `${Math.max(0.3, x(task.estEnd) - x(task.estStart))}%`,
                      }}
                    />
                  </div>
                );
              })}
            {t.short && (
              <span
                className="absolute top-[58px] z-[3] text-status-delayed"
                style={{ left: `${x(t.outbound.departure)}%` }}
                title={`Short turnaround: ${t.groundMin} min, needs ${t.minTurnaroundMin}`}
              >
                <TriangleAlert aria-hidden className="size-3" />
                <span className="sr-only">Short turnaround before {t.outbound.flightNo}</span>
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

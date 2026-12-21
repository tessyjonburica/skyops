import { TriangleAlert } from 'lucide-react';
import type { Turnaround } from '@/lib/api/types';
import { lt } from '@/lib/ops-format';

const TASK_LABEL: Record<string, string> = {
  DEBOARD: 'Deboard',
  CLEAN: 'Clean',
  CATER: 'Cater',
  FUEL: 'Fuel',
  BOARD: 'Board',
};

/** One turn as a small Gantt: planned windows outlined, current estimate filled, overruns amber. */
export function TurnaroundBars({ turn, timeZone }: { turn: Turnaround; timeZone: string }) {
  const times = turn.tasks
    .flatMap((t) => [t.plannedStart, t.plannedEnd, t.estStart, t.estEnd])
    .map((s) => new Date(s).getTime());
  const start = Math.min(...times);
  const end = Math.max(...times, new Date(turn.outbound.departure).getTime());
  const span = Math.max(1, end - start);
  const x = (iso: string) => ((new Date(iso).getTime() - start) / span) * 100;
  const dep = x(turn.outbound.departure);

  return (
    <div className="mt-2 space-y-1.5">
      <p className="tabular text-xs text-ops-muted">
        {turn.inbound
          ? `${turn.inbound.flightNo} on-block ${lt(turn.inbound.arrival, timeZone)} LT`
          : 'First flight of the day'}
        {' · '}
        {turn.groundMin} min on the ground, {turn.minTurnaroundMin} min minimum
      </p>
      {turn.short && (
        <p className="flex items-center gap-1 text-xs text-status-delayed">
          <TriangleAlert aria-hidden className="size-3.5" /> Short turnaround: boarding will run
          past departure.
        </p>
      )}
      <ul className="space-y-1">
        {turn.tasks.map((t) => (
          <li key={t.task} className="grid grid-cols-[4rem_1fr] items-center gap-2 text-xs">
            <span className="text-ops-muted">{TASK_LABEL[t.task] ?? t.task}</span>
            <div className="relative h-4 rounded bg-ops-bg">
              <div
                className="absolute inset-y-0 rounded border border-ops-muted/50"
                style={{
                  left: `${x(t.plannedStart)}%`,
                  width: `${Math.max(1, x(t.plannedEnd) - x(t.plannedStart))}%`,
                }}
                title={`Planned ${lt(t.plannedStart, timeZone)}–${lt(t.plannedEnd, timeZone)} LT`}
              />
              <div
                className={`absolute inset-y-1 rounded ${t.overrun ? 'bg-status-delayed' : t.actualEnd ? 'bg-status-ontime' : 'bg-status-airborne'}`}
                style={{
                  left: `${x(t.estStart)}%`,
                  width: `${Math.max(1, x(t.estEnd) - x(t.estStart))}%`,
                }}
                title={`${t.actualEnd ? 'Done' : 'Estimate'} ${lt(t.estStart, timeZone)}–${lt(t.estEnd, timeZone)} LT${t.overrun ? ' (overrun)' : ''}`}
              />
              <div
                className="absolute inset-y-0 w-px bg-ops-text"
                style={{ left: `${dep}%` }}
                aria-hidden
              />
            </div>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-ops-muted">
        Outline: planned. Bar: estimate (green when done, amber when overrunning). Line: departure{' '}
        {lt(turn.outbound.departure, timeZone)} LT.
      </p>
    </div>
  );
}

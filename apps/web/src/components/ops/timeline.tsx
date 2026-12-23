import { localTime, zonedTimeToUtc, addDays } from '@skyops/domain';

/** A time axis for a local day (00:00 to 24:00 plus a margin), as percentages. */
export function dayAxis(date: string, tz: string, endHour = 26) {
  const start = zonedTimeToUtc(date, '00:00', tz).getTime();
  const end = start + endHour * 3_600_000;
  const span = end - start;
  const x = (iso: string | Date) => {
    const t = typeof iso === 'string' ? new Date(iso).getTime() : iso.getTime();
    return Math.min(100, Math.max(0, ((t - start) / span) * 100));
  };
  const ticks = Array.from({ length: Math.floor(endHour / 2) + 1 }, (_, i) => {
    const t = new Date(start + i * 2 * 3_600_000);
    return { left: x(t), label: localTime(t, tz), utc: t.toISOString().slice(11, 16) };
  });
  return { start, end, x, ticks, nextDay: addDays(date, 1) };
}

/** Hour labels (local, with UTC under) above a timeline. */
export function AxisHeader({
  ticks,
  labelWidth,
}: {
  ticks: Array<{ left: number; label: string; utc: string }>;
  labelWidth: string;
}) {
  return (
    <div
      className="grid text-[11px] text-ops-muted"
      style={{ gridTemplateColumns: `${labelWidth} 1fr` }}
    >
      <span className="sticky left-0 z-20 bg-ops-surface px-2">
        Local time
        <br />
        UTC
      </span>
      <div className="relative h-7">
        {ticks.map((t) => (
          <span
            key={t.left}
            className={`tabular absolute leading-tight ${t.left === 0 ? '' : '-translate-x-1/2 text-center'}`}
            style={{ left: `${t.left}%` }}
          >
            {t.label}
            <br />
            {t.utc}Z
          </span>
        ))}
      </div>
    </div>
  );
}

/** Vertical gridlines and the business-clock "now" marker behind a row. */
export function RowBackdrop({
  ticks,
  nowLeft,
}: {
  ticks: Array<{ left: number }>;
  nowLeft: number | null;
}) {
  return (
    <>
      {ticks.map((t) => (
        <div
          key={t.left}
          aria-hidden
          className="absolute inset-y-0 w-px bg-ops-border"
          style={{ left: `${t.left}%` }}
        />
      ))}
      {nowLeft !== null && nowLeft > 0 && nowLeft < 100 && (
        <div
          aria-hidden
          className="absolute inset-y-0 z-10 w-0.5 bg-brand-sunrise"
          style={{ left: `${nowLeft}%` }}
        />
      )}
    </>
  );
}

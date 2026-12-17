const MINUTE = 60_000;

export const minutesBetween = (a: Date, b: Date): number => (b.getTime() - a.getTime()) / MINUTE;

export const addHours = (d: Date, hours: number): Date =>
  new Date(d.getTime() + hours * 60 * MINUTE);

/** Minutes after local midnight of `instant` in `timeZone`, for example 06:30 → 390. */
export function localMinuteOfDay(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
  return hour * 60 + minute;
}

/** 760 → "12h40m". */
export function formatDuration(minutes: number): string {
  const sign = minutes < 0 ? '-' : '';
  const abs = Math.round(Math.abs(minutes));
  const hh = Math.floor(abs / 60);
  const mm = abs % 60;
  return `${sign}${hh}h${String(mm).padStart(2, '0')}m`;
}

/** 390 → "06:30". */
export function formatClock(minuteOfDay: number): string {
  const hh = Math.floor(minuteOfDay / 60);
  const mm = minuteOfDay % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

/** Minutes of [start, end] that fall inside [windowStart, windowEnd]. */
export function overlapMinutes(start: Date, end: Date, windowStart: Date, windowEnd: Date): number {
  const s = Math.max(start.getTime(), windowStart.getTime());
  const e = Math.min(end.getTime(), windowEnd.getTime());
  return e > s ? (e - s) / MINUTE : 0;
}

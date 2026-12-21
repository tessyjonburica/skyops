import { localTime, utcTime } from '@skyops/domain';

export const HUB_TZ = 'Africa/Lagos';

/** "14:35 LT · 13:35Z", the way ops tools show times. */
export function ltz(iso: string | null | undefined, tz: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return `${localTime(d, tz)} LT · ${utcTime(d)}`;
}

/** "14:35" local only, for tight spaces (the column header says LT). */
export function lt(iso: string | null | undefined, tz: string): string {
  return iso ? localTime(new Date(iso), tz) : '—';
}

export const pct = (v: number | null) => (v === null ? '—' : `${v.toFixed(v % 1 === 0 ? 0 : 1)}%`);

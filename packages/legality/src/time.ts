const MINUTE = 60_000;

/** Building an Intl formatter costs far more than using one, and rosters ask thousands of times. */
function perTimeZone(locale: string, options: Intl.DateTimeFormatOptions) {
  const formatters = new Map<string, Intl.DateTimeFormat>();
  return (timeZone: string): Intl.DateTimeFormat => {
    let f = formatters.get(timeZone);
    if (!f) {
      f = new Intl.DateTimeFormat(locale, { ...options, timeZone });
      formatters.set(timeZone, f);
    }
    return f;
  };
}

const hourMinute = perTimeZone('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const isoDate = perTimeZone('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' });
const dayMonth = perTimeZone('en-GB', { day: 'numeric', month: 'short' });

export const minutesBetween = (a: Date, b: Date): number => (b.getTime() - a.getTime()) / MINUTE;

export const addHours = (d: Date, hours: number): Date =>
  new Date(d.getTime() + hours * 60 * MINUTE);

/** Minutes after local midnight of `instant` in `timeZone`, for example 06:30 → 390. */
export function localMinuteOfDay(instant: Date, timeZone: string): number {
  const parts = hourMinute(timeZone).formatToParts(instant);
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

/** Local calendar date ("2027-01-15") of `instant` in `timeZone`. */
export function localDateOf(instant: Date, timeZone: string): string {
  return isoDate(timeZone).format(instant);
}

/** Whole days from date `a` to date `b` (both "YYYY-MM-DD"). */
export function daysBetweenDates(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** "15 Jan 06:00–15:45" in local time, for overlap messages. */
export function formatWindow(start: Date, end: Date, timeZone: string): string {
  const day = dayMonth(timeZone);
  const clock = (d: Date) => formatClock(localMinuteOfDay(d, timeZone));
  if (minutesBetween(start, end) === 24 * 60 && localMinuteOfDay(start, timeZone) === 0) {
    return `${day.format(start)}, all day`;
  }
  return `${day.format(start)} ${clock(start)}–${clock(end)}`;
}

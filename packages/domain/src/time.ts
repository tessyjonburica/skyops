/**
 * Time-zone helpers. Times are stored in UTC; local times are derived from the airport's
 * IANA time zone (for example Africa/Lagos). Pure functions over Intl, no library.
 */

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

interface WallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function wallClock(instant: Date, timeZone: string): WallClock {
  const parts: Record<string, number> = {};
  for (const p of formatter(timeZone).formatToParts(instant)) {
    if (p.type !== 'literal') parts[p.type] = Number(p.value);
  }
  return {
    year: parts['year'] ?? 0,
    month: parts['month'] ?? 0,
    day: parts['day'] ?? 0,
    hour: parts['hour'] ?? 0,
    minute: parts['minute'] ?? 0,
    second: parts['second'] ?? 0,
  };
}

/** Offset of `timeZone` from UTC at `instant`, in minutes (Lagos = +60). */
export function utcOffsetMinutes(instant: Date, timeZone: string): number {
  const w = wallClock(instant, timeZone);
  const asUtc = Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60_000);
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** The UTC instant of a local date ("2027-01-15") and time ("06:30") in `timeZone`. */
export function zonedTimeToUtc(localDate: string, localTime: string, timeZone: string): Date {
  const d = DATE.exec(localDate);
  const t = TIME.exec(localTime);
  if (!d || !t) throw new RangeError(`Bad local date/time: ${localDate} ${localTime}`);
  const guess = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
  // Two passes settle the offset across a daylight-saving change.
  let utc = guess - utcOffsetMinutes(new Date(guess), timeZone) * 60_000;
  utc = guess - utcOffsetMinutes(new Date(utc), timeZone) * 60_000;
  return new Date(utc);
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Local calendar date ("2027-01-15") of `instant` in `timeZone`. */
export function localDate(instant: Date, timeZone: string): string {
  const w = wallClock(instant, timeZone);
  return `${w.year}-${pad(w.month)}-${pad(w.day)}`;
}

/** Local wall-clock time ("06:30") of `instant` in `timeZone`. */
export function localTime(instant: Date, timeZone: string): string {
  const w = wallClock(instant, timeZone);
  return `${pad(w.hour)}:${pad(w.minute)}`;
}

/** UTC wall-clock time ("05:30Z") of `instant`, as shown in ops views. */
export function utcTime(instant: Date): string {
  return `${instant.toISOString().slice(11, 16)}Z`;
}

/** Adds whole days to a calendar date string, without time zones involved. */
export function addDays(date: string, days: number): string {
  const d = DATE.exec(date);
  if (!d) throw new RangeError(`Bad date: ${date}`);
  const t = new Date(Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]) + days));
  return t.toISOString().slice(0, 10);
}

/** ISO weekday of a calendar date: 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: string): number {
  const d = DATE.exec(date);
  if (!d) throw new RangeError(`Bad date: ${date}`);
  const day = new Date(Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]))).getUTCDay();
  return day === 0 ? 7 : day;
}

/** Whole days from calendar date `a` to `b` (b − a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

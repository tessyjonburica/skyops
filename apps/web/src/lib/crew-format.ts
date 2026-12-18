import { localDate, localTime, utcTime } from '@skyops/domain';

export const HUB_TZ = 'Africa/Lagos';

/** Ops time format: "07:00 LT · 06:00Z". */
export function ltz(iso: string, timeZone = HUB_TZ): string {
  const d = new Date(iso);
  return `${localTime(d, timeZone)} LT · ${utcTime(d)}`;
}

/** Local date ("2027-01-15") of an instant at the hub. */
export const hubDate = (iso: string | Date) =>
  localDate(typeof iso === 'string' ? new Date(iso) : iso, HUB_TZ);

/** 820 → "13h40". */
export function hhmm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return `${h}h${String(m).padStart(2, '0')}`;
}

export const RANK_LABEL = {
  CAPTAIN: 'Captain',
  FIRST_OFFICER: 'First Officer',
  PURSER: 'Purser',
  CABIN_CREW: 'Cabin Crew',
} as const;

export const RANK_SHORT = {
  CAPTAIN: 'CPT',
  FIRST_OFFICER: 'FO',
  PURSER: 'PUR',
  CABIN_CREW: 'CC',
} as const;

export type Rank = keyof typeof RANK_LABEL;

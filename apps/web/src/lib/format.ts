const naira = new Intl.NumberFormat('en-NG', {
  style: 'currency',
  currency: 'NGN',
  maximumFractionDigits: 0,
});

/** Money arrives as integer minor units (kobo). */
export function formatMoney(minor: number, currency = 'NGN'): string {
  if (currency === 'NGN') return naira.format(minor / 100);
  return new Intl.NumberFormat('en', { style: 'currency', currency }).format(minor / 100);
}

/** 75 → "1h 15m". */
export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m}m` : m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/** "2027-01-15" → "Fri 15 Jan", without time-zone drift. */
export function formatDay(date: string, opts: Intl.DateTimeFormatOptions = {}): string {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
    ...opts,
  }).format(new Date(`${date}T00:00:00Z`));
}

'use client';

/*
 * The last name that unlocks a booking is kept in sessionStorage after booking or lookup,
 * never in the URL, so a shared link doesn't carry personal data.
 */
const key = (locator: string) => `skyops.booking.${locator.toUpperCase()}`;

export function rememberBooking(locator: string, lastName: string) {
  window.sessionStorage.setItem(key(locator), lastName);
}

export function recallBooking(locator: string): string | null {
  return typeof window === 'undefined' ? null : window.sessionStorage.getItem(key(locator));
}

export function forgetBooking(locator: string) {
  window.sessionStorage.removeItem(key(locator));
}

/** Reads an RFC 9457 problem body into a sentence for the page. */
export async function problemMessage(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => null)) as { title?: string; detail?: string } | null;
  if (body?.title && body.detail) return `${body.title}. ${body.detail}`;
  return body?.detail ?? body?.title ?? `${fallback} (${res.status})`;
}

'use client';

import { useSyncExternalStore } from 'react';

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

/** A booking opened in this tab, to offer again without typing its reference. */
export interface RecentBooking {
  locator: string;
  lastName: string;
  /** "Lagos → Abuja · Fri 15 Jan" */
  trip: string;
}
const RECENT_KEY = 'skyops.recentBookings';
const RECENT_MAX = 4;

const NONE: RecentBooking[] = [];
const listeners = new Set<() => void>();
let cached: { raw: string | null; list: RecentBooking[] } = { raw: null, list: NONE };

function recentBookings(): RecentBooking[] {
  const raw = window.sessionStorage.getItem(RECENT_KEY);
  if (raw !== cached.raw) {
    let list = NONE;
    try {
      list = raw ? (JSON.parse(raw) as RecentBooking[]) : NONE;
    } catch {
      list = NONE;
    }
    cached = { raw, list };
  }
  return cached.list;
}

/** Null until the browser has said which bookings it remembers. */
export const useRecentBookings = (): RecentBooking[] | null =>
  useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    recentBookings,
    () => null,
  );

function saveRecent(list: RecentBooking[]) {
  window.sessionStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX)));
  for (const l of listeners) l();
}

export function noteBooking(booking: RecentBooking) {
  saveRecent([booking, ...recentBookings().filter((b) => b.locator !== booking.locator)]);
}

/** After a demo reset, none of them exist any more. */
export function forgetBookings() {
  for (const { locator } of recentBookings()) window.sessionStorage.removeItem(key(locator));
  saveRecent([]);
}

/** Reads an RFC 9457 problem body into a sentence for the page. */
export async function problemMessage(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => null)) as { title?: string; detail?: string } | null;
  if (body?.title && body.detail) return `${body.title}. ${body.detail}`;
  return body?.detail ?? body?.title ?? `${fallback} (${res.status})`;
}

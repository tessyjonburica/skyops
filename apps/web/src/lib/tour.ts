'use client';

import { useSyncExternalStore } from 'react';

/**
 * Where a visitor is in the guided tour. Kept in sessionStorage: it survives page loads and
 * sign-ins in this tab, and a new visit starts clean.
 */
export interface TourState {
  /** Index into TOUR_STEPS. */
  step: number;
  /** Folded down to a small button. */
  folded: boolean;
  /** The recovery plan this visitor's bad day produced. */
  planId: string | null;
  /** The disrupted booking the last step opens. */
  locator: string | null;
}

const KEY = 'skyops.tour';
const listeners = new Set<() => void>();
let cached: { raw: string | null; state: TourState | null } = { raw: null, state: null };

function read(): TourState | null {
  if (typeof window === 'undefined') return null;
  const raw = window.sessionStorage.getItem(KEY);
  if (raw !== cached.raw) {
    let state: TourState | null = null;
    try {
      state = raw ? (JSON.parse(raw) as TourState) : null;
    } catch {
      state = null;
    }
    cached = { raw, state };
  }
  return cached.state;
}

function write(state: TourState | null) {
  if (state) window.sessionStorage.setItem(KEY, JSON.stringify(state));
  else window.sessionStorage.removeItem(KEY);
  for (const l of listeners) l();
}

export function startTour(): TourState {
  const state: TourState = { step: 0, folded: false, planId: null, locator: null };
  write(state);
  return state;
}
export const endTour = () => write(null);

export function updateTour(patch: Partial<TourState>) {
  const state = read();
  if (state) write({ ...state, ...patch });
}

export function useTour(): TourState | null {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    read,
    () => null,
  );
}

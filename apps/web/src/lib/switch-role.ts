'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { DEMO_ROLES, demoRole, type Role } from './demo-roles';
import { currentSession, signInAsDemo } from './session';

/*
 * Moving between the demo's roles. Each role keeps its place in this tab, so a visitor can look at
 * a booking as the passenger, act as the controller, and come back to the same booking.
 */
const placeKey = (role: Role) => `skyops.place.${role}`;

function rememberPlace(role: Role) {
  const { pathname, search } = window.location;
  if (demoRole(role).desk.test(pathname)) {
    window.sessionStorage.setItem(placeKey(role), pathname + search);
  }
}

/** Drops every role's place, after a demo reset removed what they were looking at. */
export function forgetPlaces() {
  for (const { role } of DEMO_ROLES) window.sessionStorage.removeItem(placeKey(role));
}

/** The page a switch is on its way to, so the page being left doesn't flash "not for you". */
let headingTo: string | null = null;
const listeners = new Set<() => void>();
function setHeadingTo(path: string | null) {
  if (headingTo === path) return;
  headingTo = path;
  for (const l of listeners) l();
}

/** True between a role switch and its page opening. */
export function useSwitchingAway(): boolean {
  const pathname = usePathname();
  const path = useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    () => headingTo,
    () => null,
  );
  return path !== null && path !== pathname;
}

/** Every page with an account chip calls this: arriving anywhere ends the switch. */
export function useSwitchArrival() {
  const pathname = usePathname();
  useEffect(() => setHeadingTo(null), [pathname]);
}

/**
 * Signs in as a role's demo account and opens `to`, or else the page that role was last on.
 * Resolves once signed in; throws a sentence for the visitor when that fails.
 */
export function useEnterAs() {
  const router = useRouter();
  return async (role: Role, to?: string, { replace = false } = {}) => {
    const from = currentSession()?.user.role;
    if (from) rememberPlace(from);
    const href =
      to ??
      (from === role ? null : window.sessionStorage.getItem(placeKey(role))) ??
      demoRole(role).home;
    const path = new URL(href, window.location.origin).pathname;
    const moving = path !== window.location.pathname;
    if (moving) setHeadingTo(path);
    try {
      if (from !== role) await signInAsDemo(role);
    } catch (e) {
      setHeadingTo(null);
      throw e;
    }
    if (href === window.location.pathname + window.location.search) return;
    if (replace) router.replace(href);
    else router.push(href);
  };
}

const SLOW_MS = 3000;

export interface SlowAction {
  /** Key of the action that is running. */
  busy: string | null;
  slow: boolean;
  error: string | null;
  run: (key: string, action: () => Promise<void>) => Promise<void>;
}

/** Runs one sign-in at a time and says why it is slow (the free API sleeps) or failed. */
export function useSlowAction(): SlowAction {
  const [busy, setBusy] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (key: string, action: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    setError(null);
    const timer = setTimeout(() => setSlow(true), SLOW_MS);
    try {
      await action();
    } catch (e) {
      setError(
        e instanceof TypeError
          ? 'We could not reach SkyOps. It may still be waking up; try again in a moment.'
          : e instanceof Error
            ? e.message
            : 'Sign-in failed.',
      );
    } finally {
      clearTimeout(timer);
      setSlow(false);
      setBusy(null);
    }
  };
  return { busy, slow, error, run };
}

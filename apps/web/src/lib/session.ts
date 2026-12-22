'use client';

import { useSyncExternalStore } from 'react';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from '@skyops/domain';
import { API_URL } from './api';

/** What the API returns on sign-in and refresh (see AuthSession in @skyops/domain). */
export interface Session {
  user: {
    id: string;
    email: string;
    displayName: string;
    role: 'PASSENGER' | 'AGENT' | 'CREW_SCHEDULER' | 'OPS_CONTROLLER' | 'ADMIN';
    isDemo: boolean;
  };
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
}

/*
 * The session lives in localStorage: the web app (Vercel) and API (Render) are on different
 * sites, so a cookie would need SameSite=None. Access tokens last 15 minutes and are refreshed
 * on the first 401.
 */
const KEY = 'skyops.session';
const listeners = new Set<() => void>();
let cached: { raw: string | null; session: Session | null } = { raw: null, session: null };

function read(): Session | null {
  if (typeof window === 'undefined') return null;
  const raw = window.localStorage.getItem(KEY);
  if (raw !== cached.raw) {
    let session: Session | null = null;
    try {
      session = raw ? (JSON.parse(raw) as Session) : null;
    } catch {
      session = null;
    }
    cached = { raw, session };
  }
  return cached.session;
}

function emit() {
  for (const l of listeners) l();
}

export function saveSession(session: Session | null) {
  if (session) window.localStorage.setItem(KEY, JSON.stringify(session));
  else window.localStorage.removeItem(KEY);
  emit();
}

export const signOut = () => saveSession(null);

export function useSession(): Session | null {
  return useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      const onStorage = (e: StorageEvent) => e.key === KEY && onChange();
      window.addEventListener('storage', onStorage);
      return () => {
        listeners.delete(onChange);
        window.removeEventListener('storage', onStorage);
      };
    },
    read,
    () => null,
  );
}

export async function signIn(email: string, password: string): Promise<Session> {
  const res = await fetch(`${API_URL}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const p = body as { title?: string; detail?: string } | null;
    throw new Error(p?.title ?? `Sign-in failed (${res.status})`);
  }
  saveSession(body as Session);
  return body as Session;
}

/** One-click sign-in with the shared demo account of a role. */
export function signInAsDemo(role: Session['user']['role']): Promise<Session> {
  const account = DEMO_ACCOUNTS.find((a) => a.role === role);
  if (!account) throw new Error(`No demo account for ${role}`);
  return signIn(account.email, DEMO_PASSWORD);
}

async function refresh(session: Session): Promise<Session | null> {
  const res = await fetch(`${API_URL}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: session.refreshToken }),
  });
  if (!res.ok) {
    saveSession(null);
    return null;
  }
  const next = (await res.json()) as Session;
  saveSession(next);
  return next;
}

/** fetch() to the API with the signed-in user's token, refreshing it once if it has expired. */
export async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const go = (s: Session | null) =>
    fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        ...(init.headers as Record<string, string> | undefined),
        ...(s && { Authorization: `Bearer ${s.accessToken}` }),
      },
    });
  const session = read();
  const res = await go(session);
  if (res.status !== 401 || !session) return res;
  const next = await refresh(session);
  return next ? go(next) : res;
}

/** Where each role lands after signing in. */
export const HOME_BY_ROLE: Record<Session['user']['role'], string> = {
  PASSENGER: '/search',
  AGENT: '/agent',
  CREW_SCHEDULER: '/crew',
  OPS_CONTROLLER: '/ops',
  ADMIN: '/admin',
};

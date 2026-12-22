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

/** Demo sign-ins of this page load, so going back to a role is instant. */
const demoSessions = new Map<Session['user']['role'], Session>();

export const currentSession = read;

export function saveSession(session: Session | null) {
  if (session?.user.isDemo) demoSessions.set(session.user.role, session);
  if (session) window.localStorage.setItem(KEY, JSON.stringify(session));
  else window.localStorage.removeItem(KEY);
  emit();
}

export function signOut() {
  demoSessions.clear();
  saveSession(null);
}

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

async function login(email: string, password: string): Promise<Session> {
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
  return body as Session;
}

export async function signIn(email: string, password: string): Promise<Session> {
  const session = await login(email, password);
  saveSession(session);
  return session;
}

function demoLogin(role: Session['user']['role']): Promise<Session> {
  const account = DEMO_ACCOUNTS.find((a) => a.role === role);
  if (!account) throw new Error(`No demo account for ${role}`);
  return login(account.email, DEMO_PASSWORD);
}

/** One-click sign-in with the shared demo account of a role. */
export async function signInAsDemo(role: Session['user']['role']): Promise<Session> {
  const session = demoSessions.get(role) ?? (await demoLogin(role));
  saveSession(session);
  return session;
}

/**
 * A new session for the same user. A demo visitor whose week-old session ran out is signed in
 * again rather than locked out. The visitor may switch role meanwhile: that choice stands.
 */
async function refresh(session: Session): Promise<Session | null> {
  const res = await fetch(`${API_URL}/api/v1/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: session.refreshToken }),
  });
  let next: Session | null = null;
  if (res.ok) next = (await res.json()) as Session;
  else if (session.user.isDemo) next = await demoLogin(session.user.role).catch(() => null);
  if (read()?.refreshToken === session.refreshToken) saveSession(next);
  return next;
}

/**
 * fetch() to the API with the signed-in user's token, refreshing it once if it has expired.
 * `session` sends it as someone who has just been switched away from.
 */
export async function authFetch(
  path: string,
  init: RequestInit = {},
  session = read(),
): Promise<Response> {
  const go = (s: Session | null) =>
    fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        ...(init.headers as Record<string, string> | undefined),
        ...(s && { Authorization: `Bearer ${s.accessToken}` }),
      },
    });
  const res = await go(session);
  if (res.status !== 401 || !session) return res;
  const next = await refresh(session);
  return next ? go(next) : res;
}

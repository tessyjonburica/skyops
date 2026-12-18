'use client';

import { useCallback, useEffect, useState } from 'react';
import type { LegalityFinding } from './api/types';
import { authFetch } from './session';

/** A refused change: the API's problem title and detail, plus the engine's findings if any. */
export class ApiProblem extends Error {
  constructor(
    readonly title: string,
    readonly detail: string,
    readonly findings: LegalityFinding[] = [],
  ) {
    super(detail ? `${title}. ${detail}` : title);
  }
}

async function problem(res: Response): Promise<ApiProblem> {
  const body = (await res.json().catch(() => null)) as {
    title?: string;
    detail?: string;
    findings?: LegalityFinding[];
  } | null;
  return new ApiProblem(
    body?.title ?? `Request failed (${res.status})`,
    body?.detail ?? '',
    body?.findings ?? [],
  );
}

export async function crewGet<T>(path: string): Promise<T> {
  const res = await authFetch(path, { cache: 'no-store' });
  if (!res.ok) throw await problem(res);
  return (await res.json()) as T;
}

export async function crewSend<T>(path: string, body?: unknown, method = 'POST'): Promise<T> {
  const res = await authFetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  if (!res.ok) throw await problem(res);
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export type Loadable<T> =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; data: T; refreshing: boolean };

/** Loads `path` (skips while null), with a reload that keeps the old data on screen. */
export function useCrewData<T>(path: string | null): [Loadable<T>, () => void] {
  const [tick, setTick] = useState(0);
  const key = path ? `${path}#${tick}` : null;
  const [result, setResult] = useState<{
    key: string;
    outcome: { ok: true; data: T } | { ok: false; message: string };
  } | null>(null);
  const [last, setLast] = useState<T | null>(null);

  useEffect(() => {
    if (!path || !key) return;
    let live = true;
    crewGet<T>(path)
      .then((data) => {
        if (!live) return;
        setLast(data);
        setResult({ key, outcome: { ok: true, data } });
      })
      .catch((e: unknown) => {
        if (!live) return;
        setResult({
          key,
          outcome: {
            ok: false,
            message: e instanceof Error ? e.message : 'We could not reach SkyOps.',
          },
        });
      });
    return () => {
      live = false;
    };
  }, [path, key]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  let state: Loadable<T>;
  if (result && result.key === key) {
    state = result.outcome.ok
      ? { kind: 'ready', data: result.outcome.data, refreshing: false }
      : { kind: 'error', message: result.outcome.message };
  } else {
    state = last !== null ? { kind: 'ready', data: last, refreshing: true } : { kind: 'loading' };
  }
  return [state, reload];
}

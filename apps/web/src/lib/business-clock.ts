'use client';

import { useEffect, useState } from 'react';
import { API_URL } from './api';
import type { ClockState } from './api/types';

const REFRESH_MS = 30_000;

/**
 * The business clock (live or sim), read from the API every 30 s and run locally at its speed in
 * between. Returns null until the API answers. `tickMs` sets how often the value updates.
 */
export function useBusinessNow(tickMs = 1000): Date | null {
  const [anchor, setAnchor] = useState<{ state: ClockState; at: number } | null>(null);
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const load = () =>
      fetch(`${API_URL}/api/v1/clock`, { cache: 'no-store', signal: controller.signal })
        .then(async (res) => {
          if (res.ok) setAnchor({ state: (await res.json()) as ClockState, at: performance.now() });
        })
        .catch(() => undefined);
    void load();
    const refresh = setInterval(() => void load(), REFRESH_MS);
    return () => {
      controller.abort();
      clearInterval(refresh);
    };
  }, []);

  useEffect(() => {
    if (!anchor) return;
    const step = () =>
      setNow(
        new Date(
          new Date(anchor.state.now).getTime() +
            (performance.now() - anchor.at) * anchor.state.speed,
        ),
      );
    const timer = setInterval(step, tickMs);
    const first = setTimeout(step, 0);
    return () => {
      clearInterval(timer);
      clearTimeout(first);
    };
  }, [anchor, tickMs]);

  return now;
}

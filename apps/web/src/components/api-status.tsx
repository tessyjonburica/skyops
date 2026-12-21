'use client';

import { useEffect, useState } from 'react';
import { API_URL } from '@/lib/api';

type State = { kind: 'waking' } | { kind: 'up' } | { kind: 'down' };

/**
 * Free hosting sleeps when idle. Instead of a blank page, show that the ops centre is starting up,
 * then that the API is online once it answers. (The clock sits next to it in the header.)
 */
export function ApiStatus() {
  const [state, setState] = useState<State>({ kind: 'waking' });

  useEffect(() => {
    let cancelled = false;
    let attempts = 0;

    async function poll() {
      try {
        const res = await fetch(`${API_URL}/health`, { cache: 'no-store' });
        if (!res.ok) throw new Error(String(res.status));
        if (!cancelled) setState({ kind: 'up' });
        if (!cancelled) setTimeout(poll, 15_000);
      } catch {
        attempts += 1;
        // Render takes about a minute to wake; keep trying for ~2 minutes before giving up.
        if (!cancelled) setState(attempts > 24 ? { kind: 'down' } : { kind: 'waking' });
        if (!cancelled && attempts <= 24) setTimeout(poll, 5_000);
      }
    }

    void poll();
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.kind === 'up') {
    return (
      <span className="inline-flex items-center gap-2 text-sm text-ops-text">
        <span className="size-2 rounded-full bg-status-ontime" aria-hidden />
        <span className="text-ops-muted">API online</span>
      </span>
    );
  }

  if (state.kind === 'down') {
    return (
      <span className="inline-flex items-center gap-2 text-sm text-status-cancelled">
        <span className="size-2 rounded-full bg-status-cancelled" aria-hidden />
        API unreachable
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-2 text-sm text-status-delayed" role="status">
      <span className="size-2 animate-pulse rounded-full bg-status-delayed" aria-hidden />
      Ops centre starting up…
    </span>
  );
}

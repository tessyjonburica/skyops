'use client';

import { useEffect, useState } from 'react';
import type { FeedStatus } from '@/lib/api/types';
import { crewGet as staffGet, crewSend as staffSend } from '@/lib/crew-api';
import { useSession } from '@/lib/session';

/** Live / Replay switch for the ops map (shared by everyone on the demo, like the clock). */
export function FeedToggle() {
  const session = useSession();
  const allowed = session?.user.role === 'OPS_CONTROLLER' || session?.user.role === 'ADMIN';
  const [status, setStatus] = useState<FeedStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!allowed) return;
    let live = true;
    staffGet<FeedStatus>('/api/v1/ops/feed')
      .then((s) => live && setStatus(s))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [allowed]);

  if (!allowed || !status) return null;
  const choose = async (mode: 'live' | 'replay') => {
    setError(null);
    try {
      setStatus(await staffSend<FeedStatus>('/api/v1/ops/feed', { mode }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Not changed');
    }
  };
  return (
    <div
      className="flex items-center gap-1 text-xs whitespace-nowrap"
      role="group"
      aria-label="Map feed"
      title={error ?? undefined}
    >
      <span className="mr-1 text-ops-muted">Map traffic</span>
      {(['live', 'replay'] as const).map((m) => (
        <button
          key={m}
          type="button"
          aria-pressed={status.mode === m}
          onClick={() => void choose(m)}
          className="rounded-full px-3 py-1.5 ring-1 ring-white/20 aria-pressed:bg-brand-sky aria-pressed:text-white"
        >
          {m === 'live' ? 'Live' : 'Recorded'}
        </button>
      ))}
    </div>
  );
}

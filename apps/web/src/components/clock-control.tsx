'use client';

import { useEffect, useState } from 'react';
import { Clock3, FastForward, Radio } from 'lucide-react';
import { localDate, localTime, utcTime, zonedTimeToUtc } from '@skyops/domain';
import { API_URL } from '@/lib/api';
import type { ClockState } from '@/lib/api/types';
import { problemMessage } from '@/lib/booking-access';
import { formatDay } from '@/lib/format';
import { authFetch, useSession } from '@/lib/session';

const HUB_TZ = 'Africa/Lagos';
const SPEEDS = [10, 60] as const;
const REFRESH_MS = 30_000;

interface Anchor {
  state: ClockState;
  /** performance.now() when the state was read, to run the clock locally between reads. */
  at: number;
}

/**
 * The business clock in the header: "14:35 LT · 13:35Z", live or sim. Ops and admin get
 * Live / 10x / 60x and jump-to-time; everyone else sees the time the demo runs on.
 * `short` is for passengers, who think in local time only.
 */
export function ClockControl({ short = false }: { short?: boolean }) {
  const session = useSession();
  const canChange = session?.user.role === 'OPS_CONTROLLER' || session?.user.role === 'ADMIN';
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [now, setNow] = useState<Date | null>(null);
  const [open, setOpen] = useState(false);
  const [jump, setJump] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Read the server's clock now and every 30 s.
  useEffect(() => {
    const controller = new AbortController();
    const load = () =>
      fetch(`${API_URL}/api/v1/clock`, { cache: 'no-store', signal: controller.signal })
        .then(async (res) => {
          if (res.ok) setAnchor({ state: (await res.json()) as ClockState, at: performance.now() });
        })
        .catch(() => undefined); // The API may be asleep; the header shows nothing until it answers.
    void load();
    const refresh = setInterval(() => void load(), REFRESH_MS);
    return () => {
      controller.abort();
      clearInterval(refresh);
    };
  }, []);

  // Between reads, run the clock locally at its speed.
  useEffect(() => {
    if (!anchor) return;
    const step = () =>
      setNow(
        new Date(
          new Date(anchor.state.now).getTime() +
            (performance.now() - anchor.at) * anchor.state.speed,
        ),
      );
    const second = setInterval(step, 1000);
    const first = setTimeout(step, 0);
    return () => {
      clearInterval(second);
      clearTimeout(first);
    };
  }, [anchor]);

  if (!anchor || !now) return null;
  const { state } = anchor;

  const change = async (body: object) => {
    setError(null);
    const res = await authFetch('/api/v1/clock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      setError(await problemMessage(res, 'Clock not changed'));
      return;
    }
    setAnchor({ state: (await res.json()) as ClockState, at: performance.now() });
  };

  const label = state.mode === 'live' ? 'Live' : `Sim ${state.speed}x`;
  const Icon = state.mode === 'live' ? Radio : FastForward;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => canChange && setOpen((o) => !o)}
        aria-expanded={canChange ? open : undefined}
        aria-label={`Business clock, ${label}`}
        className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm whitespace-nowrap text-white/85 ring-1 ring-white/20 ${
          canChange ? 'hover:bg-white/10' : 'cursor-default'
        }`}
      >
        <Clock3 aria-hidden className="size-4" />
        <span className="tabular">
          {!short && <span className="max-sm:hidden">{formatDay(localDate(now, HUB_TZ))} </span>}
          {localTime(now, HUB_TZ)}
          {short ? ' Lagos' : ` LT · ${utcTime(now)}`}
        </span>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-1.5 text-xs ${
            state.mode === 'live' ? 'text-status-ontime' : 'text-white/75'
          }`}
        >
          <Icon aria-hidden className="size-3" />
          <span className={short ? 'max-sm:sr-only' : ''}>{label}</span>
        </span>
      </button>

      {open && canChange && (
        <div className="absolute z-30 mt-2 w-80 lg:right-0 max-w-[calc(100vw-2rem)] rounded-xl border border-ops-border bg-ops-surface p-4 text-sm text-ops-text shadow-xl">
          <p className="font-medium">Business clock</p>
          <p className="mt-1 text-xs text-ops-muted">
            Holds, payment and check-in windows and flight generation all follow it. Shared by
            everyone on the demo.
          </p>
          <div className="mt-3 flex gap-2" role="group" aria-label="Speed">
            <button
              type="button"
              aria-pressed={state.mode === 'live'}
              onClick={() => void change({ mode: 'live' })}
              className="rounded-lg px-3 py-1.5 ring-1 ring-ops-border aria-pressed:bg-brand-sky aria-pressed:text-white"
            >
              Live
            </button>
            {SPEEDS.map((speed) => (
              <button
                key={speed}
                type="button"
                aria-pressed={state.mode === 'sim' && state.speed === speed}
                onClick={() => void change({ speed })}
                className="tabular rounded-lg px-3 py-1.5 ring-1 ring-ops-border aria-pressed:bg-brand-sky aria-pressed:text-white"
              >
                {speed}x
              </button>
            ))}
          </div>
          <form
            className="mt-3 flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const [date, time] = jump.split('T');
              if (!date || !time) return;
              void change({ jumpTo: zonedTimeToUtc(date, time.slice(0, 5), HUB_TZ).toISOString() });
            }}
          >
            <label className="block flex-1">
              <span className="text-xs text-ops-muted">Jump to (Lagos time)</span>
              <input
                type="datetime-local"
                required
                value={jump}
                onChange={(e) => setJump(e.target.value)}
                className="tabular mt-1 w-full rounded-lg border border-ops-border bg-ops-bg px-2 py-1.5 [color-scheme:dark]"
              />
            </label>
            <button type="submit" className="btn btn-primary px-3 py-2">
              Jump
            </button>
          </form>
          {error && (
            <p role="alert" className="mt-2 text-xs text-status-cancelled">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

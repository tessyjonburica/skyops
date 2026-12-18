'use client';

import { useState } from 'react';
import { ArrowRight, Check, X } from 'lucide-react';
import type { Swap } from '@/lib/api/types';
import { crewSend, type Loadable } from '@/lib/crew-api';
import { ltz } from '@/lib/crew-format';
import { ErrorBox } from './crew-scheduler';
import { FindingsList } from './findings-list';
import { LegalityBadge } from './legality-badge';

/** Swap requests: pending first with live legality for the receiving crew member. */
export function SwapsList({
  state,
  canEdit,
  onDecided,
  onRetry,
}: {
  state: Loadable<Swap[]>;
  canEdit: boolean;
  onDecided: () => void;
  onRetry: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ id: string; text: string } | null>(null);

  if (state.kind === 'loading') return <p className="text-sm text-ops-muted">Loading swaps…</p>;
  if (state.kind === 'error') return <ErrorBox message={state.message} onRetry={onRetry} />;
  if (state.data.length === 0) {
    return (
      <p className="rounded-xl border border-ops-border bg-ops-surface p-6 text-sm text-ops-muted">
        No swap requests yet. Select a duty on the roster and choose Swap to hand it to a colleague.
      </p>
    );
  }

  const decide = async (s: Swap, decision: 'approve' | 'reject') => {
    setBusy(s.id);
    setMessage(null);
    try {
      await crewSend(`/api/v1/roster/swaps/${s.id}/${decision}`, {});
      onDecided();
    } catch (e) {
      setMessage({ id: s.id, text: e instanceof Error ? e.message : 'Could not decide' });
    } finally {
      setBusy(null);
    }
  };

  const sorted = [...state.data].sort(
    (a, b) => Number(b.status === 'PENDING') - Number(a.status === 'PENDING'),
  );
  return (
    <ul className="space-y-3">
      {sorted.map((s) => (
        <li key={s.id} className="rounded-xl border border-ops-border bg-ops-surface p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="flex flex-wrap items-center gap-2 font-medium">
                {s.from.name} <ArrowRight aria-hidden className="size-4 text-ops-muted" />{' '}
                {s.to.name}
                <span className="tabular text-sm text-ops-muted">· {s.label}</span>
              </p>
              <p className="tabular text-xs text-ops-muted">
                {ltz(s.startAt)} → {ltz(s.endAt)}
              </p>
              <p className="mt-1 text-sm text-ops-muted">“{s.reason}”</p>
            </div>
            <div className="flex items-center gap-2">
              <LegalityBadge verdict={s.verdict} />
              <span className="rounded-full px-2 py-0.5 text-xs ring-1 ring-ops-border">
                {s.status === 'PENDING'
                  ? 'Pending'
                  : s.status === 'APPROVED'
                    ? 'Approved'
                    : 'Rejected'}
              </span>
            </div>
          </div>
          {s.findings.length > 0 && <FindingsList findings={s.findings} />}
          {s.status === 'PENDING' && canEdit && (
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={busy !== null || s.verdict === 'ILLEGAL'}
                title={
                  s.verdict === 'ILLEGAL' ? 'Not legal for the receiving crew member' : undefined
                }
                onClick={() => void decide(s, 'approve')}
                className="inline-flex items-center gap-1.5 rounded-md bg-status-ontime px-3 py-1.5 text-sm font-semibold text-ops-bg disabled:opacity-40"
              >
                <Check aria-hidden className="size-4" /> Approve
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void decide(s, 'reject')}
                className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm ring-1 ring-ops-border"
              >
                <X aria-hidden className="size-4" /> Reject
              </button>
            </div>
          )}
          {message?.id === s.id && (
            <p role="alert" className="mt-2 text-sm text-status-cancelled">
              {message.text}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

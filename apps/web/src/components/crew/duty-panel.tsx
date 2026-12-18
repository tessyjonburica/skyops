'use client';

import { useState } from 'react';
import { Clock, FlaskConical, Repeat, Trash2, X } from 'lucide-react';
import type { CrewMember, CrewRoster, RosterCheckResult, RosterDuty, Swap } from '@/lib/api/types';
import { ApiProblem, crewSend, useCrewData } from '@/lib/crew-api';
import { hhmm, ltz, RANK_LABEL } from '@/lib/crew-format';
import { FindingsList } from './findings-list';
import { LegalityBadge } from './legality-badge';

type Action = 'none' | 'whatif' | 'swap' | 'remove';

/** One duty in full: legs with LT and UTC, the verdict and every reason, and what to do next. */
export function DutyPanel({
  crew,
  duty,
  canEdit,
  onClose,
  onChanged,
  onRemoved,
}: {
  crew: CrewRoster;
  duty: RosterDuty;
  canEdit: boolean;
  onClose: () => void;
  onChanged: () => void;
  onRemoved: () => void;
}) {
  const [action, setAction] = useState<Action>('none');
  const isFlight = duty.type === 'FLIGHT' || duty.type === 'DEADHEAD';

  return (
    <section className="sticky top-4 space-y-4 rounded-xl border border-ops-border bg-ops-surface p-5">
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs text-ops-muted">
            {crew.crew.name} · {RANK_LABEL[crew.crew.rank as keyof typeof RANK_LABEL]} ·{' '}
            {crew.crew.ruleSet}
          </p>
          <h2 className="tabular mt-1 text-lg font-semibold">{duty.pairingCode ?? duty.label}</h2>
          {duty.pairingCode && <p className="text-sm text-ops-muted">{duty.label}</p>}
        </div>
        <button
          type="button"
          aria-label="Close"
          onClick={onClose}
          className="text-ops-muted hover:text-ops-text"
        >
          <X aria-hidden className="size-4" />
        </button>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <LegalityBadge verdict={duty.verdict} />
        {isFlight && (
          <span className="tabular text-xs text-ops-muted">
            {duty.legs.length} legs · {hhmm(duty.flightMinutes)} flying
          </span>
        )}
      </div>

      <dl className="tabular grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
        <dt className="text-ops-muted">{duty.type === 'OFF' ? 'From' : 'Report'}</dt>
        <dd>{ltz(duty.startAt)}</dd>
        <dt className="text-ops-muted">{duty.type === 'OFF' ? 'To' : 'Release'}</dt>
        <dd>{ltz(duty.endAt)}</dd>
      </dl>

      {duty.legs.length > 0 && (
        <ol className="space-y-1.5 text-xs">
          {duty.legs.map((l) => (
            <li key={l.legId} className="rounded-lg bg-ops-bg px-3 py-2">
              <div className="flex items-center justify-between">
                <span className="tabular font-semibold">
                  {l.flightNo} {l.origin}→{l.destination}
                </span>
                <span className="tabular text-ops-muted">{l.aircraftType}</span>
              </div>
              <div className="tabular mt-1 text-ops-muted">
                {ltz(l.std, l.originTimeZone)} → {ltz(l.sta, l.destinationTimeZone)}
              </div>
              {l.delayMinutes > 0 && (
                <div className="tabular mt-1 flex items-center gap-1 text-status-delayed">
                  <Clock aria-hidden className="size-3" /> Delayed {l.delayMinutes} min · ETD{' '}
                  {ltz(l.etd ?? l.std, l.originTimeZone)}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}

      <div>
        <h3 className="text-xs font-semibold tracking-wide text-ops-muted uppercase">Why</h3>
        {duty.findings.length === 0 ? (
          <p className="mt-1 text-sm">
            {duty.type === 'OFF'
              ? 'A rostered day off: no duty can be put here.'
              : 'Every rule passes with more than an hour to spare.'}
          </p>
        ) : (
          <FindingsList findings={duty.findings} />
        )}
      </div>

      {duty.type !== 'OFF' && (
        <div className="flex flex-wrap gap-2 border-t border-ops-border pt-4">
          {isFlight && (
            <ActionButton
              active={action === 'whatif'}
              onClick={() => setAction(action === 'whatif' ? 'none' : 'whatif')}
            >
              <FlaskConical aria-hidden className="size-4" /> What if delayed?
            </ActionButton>
          )}
          {canEdit && (
            <ActionButton
              active={action === 'swap'}
              onClick={() => setAction(action === 'swap' ? 'none' : 'swap')}
            >
              <Repeat aria-hidden className="size-4" /> Swap
            </ActionButton>
          )}
          {canEdit && (
            <ActionButton
              active={action === 'remove'}
              onClick={() => setAction(action === 'remove' ? 'none' : 'remove')}
            >
              <Trash2 aria-hidden className="size-4" /> Remove
            </ActionButton>
          )}
        </div>
      )}
      {duty.type === 'OFF' && canEdit && (
        <ActionButton active={action === 'remove'} onClick={() => setAction('remove')}>
          <Trash2 aria-hidden className="size-4" /> Remove day off
        </ActionButton>
      )}

      {action === 'whatif' && <WhatIf crewId={crew.crew.id} duty={duty} />}
      {action === 'swap' && <SwapForm crew={crew} duty={duty} onDone={onChanged} />}
      {action === 'remove' && (
        <RemoveConfirm duty={duty} onRemoved={onRemoved} onCancel={() => setAction('none')} />
      )}
    </section>
  );
}

function ActionButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm ring-1 ${
        active ? 'bg-brand-sky/15 ring-brand-sky' : 'ring-ops-border hover:bg-ops-bg'
      }`}
    >
      {children}
    </button>
  );
}

/** Dry run: the same roster with one leg late. Nothing is saved. */
function WhatIf({ crewId, duty }: { crewId: string; duty: RosterDuty }) {
  const [legId, setLegId] = useState(duty.legs.at(-1)?.legId ?? '');
  const [minutes, setMinutes] = useState(120);
  const [result, setResult] = useState<RosterCheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(
        await crewSend<RosterCheckResult>('/api/v1/legality/check', {
          crewId,
          delays: [{ legId, minutes }],
        }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check failed');
    } finally {
      setBusy(false);
    }
  };
  const after = result?.duties.find((d) => d.assignmentId === duty.assignmentId);

  return (
    <div className="space-y-3 rounded-lg bg-ops-bg p-3 text-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs text-ops-muted">
          Leg
          <select
            value={legId}
            onChange={(e) => setLegId(e.target.value)}
            className="tabular rounded-md bg-ops-surface px-2 py-1 text-ops-text ring-1 ring-ops-border"
          >
            {duty.legs.map((l) => (
              <option key={l.legId} value={l.legId}>
                {l.flightNo} {l.origin}→{l.destination}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-ops-muted">
          Late by (min)
          <input
            type="number"
            min={1}
            max={1440}
            step={15}
            value={minutes}
            onChange={(e) => setMinutes(Number(e.target.value))}
            className="tabular w-24 rounded-md bg-ops-surface px-2 py-1 text-ops-text ring-1 ring-ops-border"
          />
        </label>
        <button
          type="button"
          disabled={busy || !legId}
          onClick={() => void run()}
          className="rounded-md bg-brand-sky px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          {busy ? 'Checking…' : 'Check'}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-status-cancelled">
          {error}
        </p>
      )}
      {after && (
        <div role="status" className="space-y-2">
          <p className="flex items-center gap-2">
            Would be <LegalityBadge verdict={after.verdict} /> · release {ltz(after.endAt)}
          </p>
          {after.findings.length > 0 && <FindingsList findings={after.findings} />}
          {result &&
            result.changed.filter((c) => c.assignmentId !== duty.assignmentId).length > 0 && (
              <p className="text-xs text-ops-muted">
                Also changes:{' '}
                {result.changed
                  .filter((c) => c.assignmentId !== duty.assignmentId)
                  .map((c) => `${c.label} (${c.from.toLowerCase()} → ${c.to.toLowerCase()})`)
                  .join(', ')}
              </p>
            )}
        </div>
      )}
    </div>
  );
}

/** Hand this duty to a colleague of the same rank; the request shows their legality first. */
function SwapForm({
  crew,
  duty,
  onDone,
}: {
  crew: CrewRoster;
  duty: RosterDuty;
  onDone: () => void;
}) {
  const [people] = useCrewData<CrewMember[]>(
    `/api/v1/crew?rank=${crew.crew.rank}&base=${crew.crew.base}`,
  );
  const [toCrewId, setToCrewId] = useState('');
  const [reason, setReason] = useState('');
  const [sent, setSent] = useState<Swap | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    try {
      const swap = await crewSend<Swap>('/api/v1/roster/swaps', {
        assignmentId: duty.assignmentId,
        toCrewId,
        reason,
      });
      setSent(swap);
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Swap request failed');
    }
  };

  if (sent) {
    return (
      <div role="status" className="space-y-2 rounded-lg bg-ops-bg p-3 text-sm">
        <p>
          Swap to {sent.to.name} requested: <LegalityBadge verdict={sent.verdict} />. Approve it on
          the Swaps tab.
        </p>
        {sent.findings.length > 0 && <FindingsList findings={sent.findings} />}
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-lg bg-ops-bg p-3 text-sm">
      <label className="flex flex-col gap-1 text-xs text-ops-muted">
        Give to
        <select
          value={toCrewId}
          onChange={(e) => setToCrewId(e.target.value)}
          className="rounded-md bg-ops-surface px-2 py-1 text-ops-text ring-1 ring-ops-border"
        >
          <option value="">
            Choose a {RANK_LABEL[crew.crew.rank as keyof typeof RANK_LABEL].toLowerCase()}…
          </option>
          {people.kind === 'ready' &&
            people.data
              .filter((p) => p.id !== crew.crew.id)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.staffNo}, {p.qualifications.join('/')})
                </option>
              ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-ops-muted">
        Reason
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Agreed with colleague"
          className="rounded-md bg-ops-surface px-2 py-1 text-ops-text ring-1 ring-ops-border"
        />
      </label>
      <button
        type="button"
        disabled={!toCrewId || reason.trim().length < 3}
        onClick={() => void submit()}
        className="rounded-md bg-brand-sky px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-50"
      >
        Request swap
      </button>
      {error && (
        <p role="alert" className="text-status-cancelled">
          {error}
        </p>
      )}
    </div>
  );
}

function RemoveConfirm({
  duty,
  onRemoved,
  onCancel,
}: {
  duty: RosterDuty;
  onRemoved: () => void;
  onCancel: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    try {
      await crewSend(`/api/v1/roster/assignments/${duty.assignmentId}`, undefined, 'DELETE');
      onRemoved();
    } catch (e) {
      setError(e instanceof ApiProblem ? e.message : 'Could not remove it');
    }
  };
  return (
    <div
      role="alertdialog"
      aria-label="Remove from roster"
      className="space-y-2 rounded-lg border border-status-delayed/50 bg-status-delayed/10 p-3 text-sm"
    >
      <p>Take {duty.pairingCode ?? duty.label} off this roster? The position opens up again.</p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void remove()}
          className="rounded-md bg-status-delayed px-3 py-1.5 font-semibold text-ops-bg"
        >
          Remove
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md px-3 py-1.5 ring-1 ring-ops-border"
        >
          Keep
        </button>
      </div>
      {error && (
        <p role="alert" className="text-status-cancelled">
          {error}
        </p>
      )}
    </div>
  );
}

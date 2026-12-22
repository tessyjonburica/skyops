'use client';

import { useEffect, useRef, useState } from 'react';
import { DoorOpen, Timer, X } from 'lucide-react';
import type { LegStatus } from '@skyops/domain';
import { LegalityBadge } from '@/components/crew/legality-badge';
import { StatusBadge } from '@/components/status-badge';
import type { GatePlan, LegDelayResult, OpsLeg, Turnaround } from '@/lib/api/types';
import {
  crewGet as staffGet,
  crewSend as staffSend,
  useCrewData as useStaffData,
} from '@/lib/crew-api';
import { ltz } from '@/lib/ops-format';
import { TurnaroundBars } from './turnaround-bars';

/** What a controller can move a flight to next, by hand. */
const NEXT: Partial<Record<LegStatus, LegStatus[]>> = {
  SCHEDULED: ['BOARDING'],
  DELAYED: ['BOARDING'],
  BOARDING: ['DEPARTED'],
  DEPARTED: ['AIRBORNE'],
  AIRBORNE: ['LANDED'],
  DIVERTED: ['LANDED'],
  LANDED: ['ARRIVED'],
};
const CAN_DELAY: LegStatus[] = ['SCHEDULED', 'DELAYED', 'BOARDING'];
const CAN_CANCEL: LegStatus[] = ['SCHEDULED', 'DELAYED', 'BOARDING'];
const ALTERNATES = ['LOS', 'ABV', 'PHC', 'KAN', 'ENU', 'ACC'];

type Panel = 'delay' | 'gate' | 'cancel' | 'divert' | null;

/**
 * One flight's detail and actions: delay, move along, cancel, divert, change gate, plus its
 * turnaround. Shortcuts: D delay, G gate, Esc close.
 */
export function LegDrawer({
  leg,
  onClose,
  onChanged,
}: {
  leg: OpsLeg;
  onClose: () => void;
  onChanged: (message: string) => void;
}) {
  const status = leg.status as LegStatus;
  const [panel, setPanel] = useState<Panel>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [turn] = useStaffData<Turnaround>(
    leg.tail ? `/api/v1/ops/legs/${leg.id}/turnaround?v=${leg.version}` : null,
  );
  const first = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName)) return;
      if (e.key === 'Escape') onClose();
      if ((e.key === 'd' || e.key === 'D') && CAN_DELAY.includes(status)) setPanel('delay');
      if (e.key === 'g' || e.key === 'G') setPanel('gate');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, status]);

  useEffect(() => {
    first.current?.focus();
  }, [leg.id]);

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    try {
      const message = await fn();
      setPanel(null);
      onChanged(message);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work.');
    } finally {
      setBusy(false);
    }
  };

  const setStatus = (to: LegStatus, extra: Record<string, string> = {}) =>
    run(async () => {
      await staffSend(
        `/api/v1/ops/legs/${leg.id}/status`,
        { status: to, version: leg.version, ...extra },
        'PATCH',
      );
      return `${leg.flightNo} is now ${to.toLowerCase()}.`;
    });

  return (
    <aside
      aria-label={`Flight ${leg.flightNo}`}
      className="flex h-full min-h-0 flex-col border-l border-ops-border bg-ops-surface"
    >
      <div className="flex items-start justify-between gap-2 border-b border-ops-border p-4">
        <div>
          <p className="tabular text-xl font-semibold">
            {leg.flightNo}{' '}
            <span className="text-ops-muted">
              {leg.origin}–{leg.destination}
            </span>
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={status} />
            {leg.crewLegality && <LegalityBadge verdict={leg.crewLegality} compact />}
            <span className="tabular text-xs text-ops-muted">
              {leg.tail ?? 'No aircraft'} · {leg.aircraftType} · {leg.booked}/{leg.seatsTotal} pax
            </span>
          </div>
        </div>
        <button
          ref={first}
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="rounded p-1 hover:bg-white/10"
        >
          <X aria-hidden className="size-5" />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-auto p-4 text-sm">
        <dl className="tabular grid grid-cols-[5.5rem_1fr] gap-y-1 text-xs">
          <dt className="text-ops-muted">STD</dt>
          <dd>{ltz(leg.std, leg.originTimeZone)}</dd>
          {leg.etd && (
            <>
              <dt className="text-ops-muted">ETD</dt>
              <dd className="text-status-delayed">
                {ltz(leg.etd, leg.originTimeZone)} (+{leg.delayMin} min)
              </dd>
            </>
          )}
          {leg.atd && (
            <>
              <dt className="text-ops-muted">Off-block</dt>
              <dd>{ltz(leg.atd, leg.originTimeZone)}</dd>
            </>
          )}
          <dt className="text-ops-muted">STA</dt>
          <dd>{ltz(leg.sta, leg.destinationTimeZone)}</dd>
          {leg.eta && (
            <>
              <dt className="text-ops-muted">ETA</dt>
              <dd>{ltz(leg.eta, leg.destinationTimeZone)}</dd>
            </>
          )}
          {leg.ata && (
            <>
              <dt className="text-ops-muted">On-block</dt>
              <dd>{ltz(leg.ata, leg.destinationTimeZone)}</dd>
            </>
          )}
          <dt className="text-ops-muted">Gate</dt>
          <dd>{leg.gate ?? 'Not assigned'}</dd>
        </dl>

        <div className="flex flex-wrap gap-2">
          {CAN_DELAY.includes(status) && (
            <ActionButton onClick={() => setPanel('delay')} shortcut="D">
              Delay
            </ActionButton>
          )}
          <ActionButton onClick={() => setPanel('gate')} shortcut="G">
            Gate
          </ActionButton>
          {(NEXT[status] ?? []).map((to) => (
            <ActionButton key={to} disabled={busy} onClick={() => void setStatus(to)}>
              Mark {to.toLowerCase()}
            </ActionButton>
          ))}
          {status === 'AIRBORNE' && (
            <ActionButton onClick={() => setPanel('divert')}>Divert</ActionButton>
          )}
          {CAN_CANCEL.includes(status) && (
            <ActionButton tone="danger" onClick={() => setPanel('cancel')}>
              Cancel flight
            </ActionButton>
          )}
        </div>

        {panel === 'delay' && (
          <DelayForm
            busy={busy}
            onCancel={() => setPanel(null)}
            onSubmit={(minutes, cause) =>
              void run(async () => {
                const r = await staffSend<LegDelayResult>(`/api/v1/ops/legs/${leg.id}/delay`, {
                  minutes,
                  cause,
                });
                return `${leg.flightNo} delayed ${minutes} min${r.knockOns ? `; ${r.knockOns} later flight${r.knockOns > 1 ? 's' : ''} on ${leg.tail} pushed back` : ''}.`;
              })
            }
          />
        )}
        {panel === 'gate' && (
          <GateForm
            leg={leg}
            busy={busy}
            onCancel={() => setPanel(null)}
            onSubmit={(gate) =>
              void run(async () => {
                await staffSend(
                  `/api/v1/ops/legs/${leg.id}/gate`,
                  { gate, version: leg.version },
                  'PATCH',
                );
                return gate
                  ? `${leg.flightNo} moved to gate ${gate}.`
                  : `${leg.flightNo} gate cleared.`;
              })
            }
          />
        )}
        {panel === 'cancel' && (
          <ReasonForm
            title={`Cancel ${leg.flightNo}?`}
            note={`${leg.booked} passengers will need rebooking. SkyOps builds a recovery plan for you to review.`}
            confirm="Cancel flight"
            busy={busy}
            onCancel={() => setPanel(null)}
            onSubmit={(cause) => void setStatus('CANCELLED', { cause })}
          />
        )}
        {panel === 'divert' && (
          <ReasonForm
            title={`Divert ${leg.flightNo}`}
            confirm="Divert"
            busy={busy}
            alternates={ALTERNATES.filter((a) => a !== leg.origin && a !== leg.destination)}
            onCancel={() => setPanel(null)}
            onSubmit={(cause, divertTo) =>
              void setStatus('DIVERTED', { cause, divertTo: divertTo ?? '' })
            }
          />
        )}
        {error && (
          <p
            role="alert"
            className="rounded-lg border border-status-cancelled/40 bg-status-cancelled/10 p-2 text-xs text-status-cancelled"
          >
            {error}
          </p>
        )}

        <section>
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ops-muted">
            <Timer aria-hidden className="size-3.5" /> Turnaround before departure
          </h3>
          {!leg.tail && <p className="mt-2 text-xs text-ops-muted">No aircraft assigned yet.</p>}
          {turn.kind === 'loading' && leg.tail && (
            <p className="mt-2 text-xs text-ops-muted">Loading…</p>
          )}
          {turn.kind === 'error' && <p className="mt-2 text-xs text-ops-muted">{turn.message}</p>}
          {turn.kind === 'ready' && (
            <TurnaroundBars turn={turn.data} timeZone={leg.originTimeZone} />
          )}
        </section>
      </div>
    </aside>
  );
}

function ActionButton({
  children,
  onClick,
  shortcut,
  tone,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  shortcut?: string;
  tone?: 'danger';
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ring-1 disabled:opacity-50 ${
        tone === 'danger'
          ? 'text-status-cancelled ring-status-cancelled/40 hover:bg-status-cancelled/10'
          : 'ring-ops-border hover:bg-white/10'
      }`}
    >
      {children}
      {shortcut && (
        <kbd className="tabular rounded border border-ops-border px-1 text-[10px] text-ops-muted">
          {shortcut}
        </kbd>
      )}
    </button>
  );
}

const inputClass =
  'mt-1 w-full rounded-lg border border-ops-border bg-ops-bg px-2 py-1.5 text-sm [color-scheme:dark]';

function DelayForm({
  busy,
  onCancel,
  onSubmit,
}: {
  busy: boolean;
  onCancel: () => void;
  onSubmit: (minutes: number, cause: string) => void;
}) {
  const [minutes, setMinutes] = useState(60);
  const [cause, setCause] = useState('Late inbound aircraft');
  return (
    <form
      className="space-y-2 rounded-lg border border-ops-border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(minutes, cause);
      }}
    >
      <p className="font-medium">Delay against schedule</p>
      <label className="block text-xs text-ops-muted">
        Minutes late
        <input
          type="number"
          min={1}
          max={1440}
          required
          value={minutes}
          onChange={(e) => setMinutes(Number(e.target.value))}
          className={`tabular ${inputClass}`}
          autoFocus
        />
      </label>
      <label className="block text-xs text-ops-muted">
        Reason
        <input
          required
          minLength={3}
          maxLength={120}
          value={cause}
          onChange={(e) => setCause(e.target.value)}
          className={inputClass}
        />
      </label>
      <p className="text-xs text-ops-muted">
        Later flights on the same aircraft move too if their turnaround no longer fits; crew
        legality is re-checked.
      </p>
      <FormButtons busy={busy} confirm="Delay flight" onCancel={onCancel} />
    </form>
  );
}

function GateForm({
  leg,
  busy,
  onCancel,
  onSubmit,
}: {
  leg: OpsLeg;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (gate: string | null) => void;
}) {
  const [plan, setPlan] = useState<GatePlan | null>(null);
  const [gate, setGate] = useState(leg.gate ?? '');
  useEffect(() => {
    let live = true;
    staffGet<GatePlan>(`/api/v1/ops/gates?airport=${leg.origin}&date=${leg.serviceDate}`)
      .then((p) => live && setPlan(p))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [leg.origin, leg.serviceDate]);
  return (
    <form
      className="space-y-2 rounded-lg border border-ops-border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(gate || null);
      }}
    >
      <p className="flex items-center gap-1.5 font-medium">
        <DoorOpen aria-hidden className="size-4" /> Departure gate at {leg.origin}
      </p>
      <label className="block text-xs text-ops-muted">
        Gate
        <select
          value={gate}
          onChange={(e) => setGate(e.target.value)}
          className={`tabular ${inputClass}`}
          autoFocus
        >
          <option value="">No gate</option>
          {plan?.gates.map((g) => (
            <option key={g.code} value={g.code} disabled={!g.isActive}>
              {g.code} · {g.size === 'WIDE_BODY' ? 'wide-body' : 'narrow-body'} · {g.slots.length}{' '}
              flights
            </option>
          ))}
        </select>
      </label>
      <p className="text-xs text-ops-muted">
        The API refuses a gate that is too small or busy within 15 minutes.
      </p>
      <FormButtons busy={busy} confirm="Change gate" onCancel={onCancel} />
    </form>
  );
}

function ReasonForm({
  title,
  note,
  confirm,
  busy,
  alternates,
  onCancel,
  onSubmit,
}: {
  title: string;
  note?: string;
  confirm: string;
  busy: boolean;
  alternates?: string[];
  onCancel: () => void;
  onSubmit: (cause: string, divertTo?: string) => void;
}) {
  const [cause, setCause] = useState('');
  const [divertTo, setDivertTo] = useState(alternates?.[0] ?? '');
  return (
    <form
      className="space-y-2 rounded-lg border border-ops-border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(cause, alternates ? divertTo : undefined);
      }}
    >
      <p className="font-medium">{title}</p>
      {note && <p className="text-xs text-ops-muted">{note}</p>}
      {alternates && (
        <label className="block text-xs text-ops-muted">
          Alternate airport
          <select
            value={divertTo}
            onChange={(e) => setDivertTo(e.target.value)}
            className={`tabular ${inputClass}`}
          >
            {alternates.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
      )}
      <label className="block text-xs text-ops-muted">
        Reason
        <input
          required
          minLength={3}
          maxLength={120}
          value={cause}
          onChange={(e) => setCause(e.target.value)}
          className={inputClass}
          autoFocus
        />
      </label>
      <FormButtons busy={busy} confirm={confirm} onCancel={onCancel} />
    </form>
  );
}

function FormButtons({
  busy,
  confirm,
  onCancel,
}: {
  busy: boolean;
  confirm: string;
  onCancel: () => void;
}) {
  return (
    <div className="flex justify-end gap-2 pt-1">
      <button
        type="button"
        onClick={onCancel}
        className="rounded-lg px-3 py-1.5 text-xs ring-1 ring-ops-border"
      >
        Back
      </button>
      <button
        type="submit"
        disabled={busy}
        className="rounded-lg bg-brand-sky px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
      >
        {busy ? 'Working…' : confirm}
      </button>
    </div>
  );
}

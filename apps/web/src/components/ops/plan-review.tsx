'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  CircleHelp,
  DoorOpen,
  Lock,
  RefreshCw,
  ShieldCheck,
  Timer,
  Undo2,
  UserRound,
  Users,
} from 'lucide-react';
import type {
  CrewLine,
  GateLine,
  PaxLine,
  PlanLine,
  RebookJourney,
  RecoveryPlan,
} from '@/lib/api/types';
import { timeZoneOf } from '@/lib/airports';
import { crewSend, useCrewData } from '@/lib/crew-api';
import { RANK_LABEL, type Rank } from '@/lib/crew-format';
import { formatMoney } from '@/lib/format';
import { ltz } from '@/lib/ops-format';
import { useOpsSocket } from '@/lib/ops-socket';
import { authFetch, currentSession, useSession } from '@/lib/session';
import { LegalityBadge } from '../crew/legality-badge';
import { PageGuide } from '../page-guide';
import { RoleGate } from '../role-gate';
import { PlanStatusBadge } from './plan-status';
import { Counts } from './recovery-list';

const SOURCE_LABEL: Record<string, string> = { STANDBY: 'Standby', DAY_OFF: 'Day off' };

/**
 * One recovery plan, for review: crew replacements, passenger rebookings in priority order and
 * gate moves, each with before → after. Lines can be left out and alternatives picked; one
 * approval applies the lot in a single transaction. The first controller to open it holds it.
 */
export function PlanReview() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const session = useSession();
  const userId = session?.user.id ?? null;
  const allowed = session?.user.role === 'OPS_CONTROLLER' || session?.user.role === 'ADMIN';
  const path = `/api/v1/recovery-plans/${id}`;
  const [plan, reload] = useCrewData<RecoveryPlan>(allowed ? path : null);
  useOpsSocket(allowed ? reload : undefined);
  const [exclude, setExclude] = useState<Set<string>>(new Set());
  const [choices, setChoices] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Take the review lock while the page is open; let go on leaving.
  useEffect(() => {
    if (!allowed || !userId) return;
    let live = true;
    // Release as whoever opened it: a role switch changes the session before this cleans up.
    const reviewer = currentSession();
    crewSend(`${path}/open`)
      .then(() => live && reload())
      .catch(() => undefined);
    return () => {
      live = false;
      void authFetch(`${path}/release`, { method: 'POST' }, reviewer).catch(() => undefined);
    };
  }, [allowed, userId, path, reload]);

  const act = useCallback(
    async (label: string, run: () => Promise<void>) => {
      setBusy(label);
      setMessage(null);
      try {
        await run();
      } catch (e) {
        setMessage(e instanceof Error ? e.message : 'That did not work.');
      } finally {
        setBusy(null);
        reload();
      }
    },
    [reload],
  );

  const lines = useMemo(() => (plan.kind === 'ready' ? plan.data.lines : []), [plan]);
  if (!allowed)
    return (
      <RoleGate role="OPS_CONTROLLER" title="Ops controllers only">
        Recovery plans are approved by ops controllers and admins.
      </RoleGate>
    );
  if (plan.kind === 'loading')
    return (
      <p role="status" className="m-6 text-ops-muted">
        Loading the plan…
      </p>
    );
  if (plan.kind === 'error') return <p className="m-6 text-ops-muted">{plan.message}</p>;

  const p = plan.data;
  const editable = p.status === 'PROPOSED' && p.lockedByMe;
  const crew = lines.filter((l): l is CrewLine => l.kind === 'CREW');
  const pax = lines.filter((l): l is PaxLine => l.kind === 'PAX');
  const gates = lines.filter((l): l is GateLine => l.kind === 'GATE');
  const included = (l: PlanLine) => !exclude.has(l.id);
  const toggle = (lineId: string) =>
    setExclude((s) => {
      const next = new Set(s);
      if (next.has(lineId)) next.delete(lineId);
      else next.add(lineId);
      return next;
    });
  const pick = (lineId: string, index: number) => setChoices((c) => ({ ...c, [lineId]: index }));

  const approve = () =>
    act('approve', async () => {
      await crewSend(`${path}/approve`, {
        basedOnVersion: p.basedOnVersion,
        exclude: [...exclude],
        choices,
      });
      setMessage('Plan applied. Passengers have their offers and crew have been told.');
    });
  const rollback = () =>
    act('rollback', async () => {
      await crewSend(`${path}/rollback`);
      setMessage('Plan rolled back. Everything is as it was before it was applied.');
    });
  const regenerate = () =>
    act('regenerate', async () => {
      const next = await crewSend<{ id: string }>(`${path}/regenerate`);
      router.push(`/ops/recovery/${next.id}`);
    });

  return (
    <main className="mx-auto w-full max-w-6xl space-y-4 p-4 pb-28">
      <Link
        href="/ops/recovery"
        className="inline-flex items-center gap-1 text-sm text-ops-muted hover:text-ops-text"
      >
        <ArrowLeft aria-hidden className="size-4" /> All plans
      </Link>

      <PageGuide name="plan" />

      <header className="space-y-2 rounded-xl border border-ops-border bg-ops-surface p-4">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="display text-2xl">Recovery plan</h1>
          <PlanStatusBadge status={p.status} />
          <Counts counts={p.counts} />
        </div>
        <ul className="space-y-1 text-sm">
          {p.disruptions.map((d) => (
            <li key={d.id}>
              <span className="tabular font-medium">{d.flightNo}</span> {d.route}:{' '}
              {d.type === 'DELAY'
                ? `delayed ${d.minutes} min`
                : d.type === 'CANCEL'
                  ? 'cancelled'
                  : `diverted to ${d.divertTo}`}
              <span className="text-ops-muted">, {d.cause}</span>
            </li>
          ))}
        </ul>
        <p className="flex items-center gap-1.5 text-xs text-ops-muted">
          <Timer aria-hidden className="size-3.5" />
          Built in {p.timings.totalMs} ms: crew {p.timings.crewMs} ms, passengers {p.timings.paxMs}{' '}
          ms, gates {p.timings.gateMs} ms, run in parallel.
        </p>
      </header>

      {p.status === 'PROPOSED' && p.lockedBy && !p.lockedByMe && (
        <Banner icon={Lock}>
          {p.lockedBy.name} is reviewing this plan. You can read it, but only they can apply it
          until they leave or 15 minutes pass.
        </Banner>
      )}
      {p.status === 'STALE' && (
        <Banner icon={RefreshCw}>
          The flights, bookings or roster changed after this plan was built, so it was not applied.{' '}
          <button
            type="button"
            onClick={regenerate}
            disabled={busy !== null}
            className="font-medium text-ops-accent underline"
          >
            Build a fresh plan
          </button>
        </Banner>
      )}
      {p.status === 'APPLIED' && p.rollbackBlockedReason && (
        <Banner icon={CircleHelp}>Rollback is no longer possible: {p.rollbackBlockedReason}</Banner>
      )}
      {message && (
        <p role="status" className="text-sm text-ops-text">
          {message}
        </p>
      )}

      <Section
        icon={UserRound}
        title="Crew"
        empty="No crew member becomes illegal."
        count={crew.length}
      >
        {crew.map((l) => (
          <CrewRow
            key={l.id}
            line={l}
            editable={editable}
            included={included(l)}
            choice={choices[l.id] ?? 0}
            onToggle={() => toggle(l.id)}
            onPick={(i) => pick(l.id, i)}
          />
        ))}
      </Section>

      <Section
        icon={Users}
        title="Passengers, in rebooking order"
        empty="No passengers need a new flight."
        count={pax.length}
      >
        {pax.map((l) => (
          <PaxRow
            key={l.id}
            line={l}
            editable={editable}
            included={included(l)}
            choice={choices[l.id] ?? 0}
            onToggle={() => toggle(l.id)}
            onPick={(i) => pick(l.id, i)}
          />
        ))}
      </Section>

      <Section icon={DoorOpen} title="Gates" empty="No gate changes." count={gates.length}>
        {gates.map((l) => (
          <li key={l.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
            <Include
              line={l}
              editable={editable}
              included={included(l)}
              onToggle={() => toggle(l.id)}
            />
            <span className="tabular font-medium">{l.flightNo}</span>
            <span className="text-ops-muted">{l.airport}</span>
            <span className="tabular">{l.fromGate ?? 'No gate'}</span>
            <ArrowRight aria-hidden className="size-4 text-ops-muted" />
            <span className="tabular font-medium">{l.toGate ?? 'Released'}</span>
            <span className="text-ops-muted">{l.reason}</span>
          </li>
        ))}
      </Section>

      <footer className="fixed inset-x-0 bottom-0 z-20 border-t border-ops-border bg-ops-raised px-4 py-3">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ops-muted">
            {p.status === 'PROPOSED'
              ? `${lines.length - exclude.size} of ${lines.length} changes will be made in one step.`
              : p.approvedBy
                ? `Applied by ${p.approvedBy.name}${p.appliedAt ? `, ${ltz(p.appliedAt, timeZoneOf('LOS'))}` : ''}.`
                : 'This plan is closed.'}
          </p>
          <div className="flex gap-2">
            {p.status === 'APPLIED' && (
              <button
                type="button"
                onClick={rollback}
                disabled={busy !== null || p.rollbackBlockedReason !== null}
                className="btn btn-quiet"
              >
                <Undo2 aria-hidden className="size-4" />
                {busy === 'rollback' ? 'Rolling back…' : 'Roll back'}
              </button>
            )}
            {p.status === 'PROPOSED' && (
              <button
                type="button"
                data-tour="approve-plan"
                onClick={approve}
                disabled={!editable || busy !== null || exclude.size === lines.length}
                className="btn btn-primary"
              >
                <ShieldCheck aria-hidden className="size-4" />
                {busy === 'approve' ? 'Applying…' : 'Approve and apply'}
              </button>
            )}
          </div>
        </div>
      </footer>
    </main>
  );
}

function Banner({ icon: Icon, children }: { icon: typeof Lock; children: React.ReactNode }) {
  return (
    <p
      role="status"
      className="flex items-start gap-2 rounded-xl border border-status-delayed/40 bg-status-delayed/10 px-4 py-2 text-sm"
    >
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-status-delayed" />
      <span>{children}</span>
    </p>
  );
}

function Section({
  icon: Icon,
  title,
  empty,
  count,
  children,
}: {
  icon: typeof Lock;
  title: string;
  empty: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={title} className="rounded-xl border border-ops-border bg-ops-surface">
      <h2 className="flex items-center gap-2 border-b border-ops-border px-4 py-2 text-sm font-semibold">
        <Icon aria-hidden className="size-4" /> {title}
        <span className="font-normal text-ops-muted">({count})</span>
      </h2>
      {count === 0 ? (
        <p className="px-4 py-3 text-sm text-ops-muted">{empty}</p>
      ) : (
        <ul className="divide-y divide-ops-border">{children}</ul>
      )}
    </section>
  );
}

function Include({
  line,
  editable,
  included,
  onToggle,
}: {
  line: PlanLine;
  editable: boolean;
  included: boolean;
  onToggle: () => void;
}) {
  return (
    <input
      type="checkbox"
      aria-label="Include this change"
      checked={included}
      disabled={!editable || line.status === 'UNRESOLVED'}
      onChange={onToggle}
      className="size-5 accent-brand-sky"
    />
  );
}

function Unresolved() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-status-delayed/40 bg-status-delayed/10 px-2 py-0.5 text-xs font-medium text-status-delayed">
      <CircleHelp aria-hidden className="size-3.5" /> Needs a decision
    </span>
  );
}

function CrewRow({
  line,
  editable,
  included,
  choice,
  onToggle,
  onPick,
}: {
  line: CrewLine;
  editable: boolean;
  included: boolean;
  choice: number;
  onToggle: () => void;
  onPick: (i: number) => void;
}) {
  const option = line.options[choice];
  return (
    <li className={`space-y-2 px-4 py-3 text-sm ${included ? '' : 'opacity-50'}`}>
      <div className="flex flex-wrap items-center gap-3">
        <Include line={line} editable={editable} included={included} onToggle={onToggle} />
        <span className="tabular font-medium">{line.pairingCode}</span>
        <span className="tabular text-ops-muted">{line.flightNos.join(' · ')}</span>
        {line.status === 'UNRESOLVED' && <Unresolved />}
      </div>
      <div className="flex flex-wrap items-center gap-3 pl-7">
        <span>
          {line.from.name}{' '}
          <span className="text-ops-muted">
            ({RANK_LABEL[line.from.rank as Rank] ?? line.from.rank})
          </span>
        </span>
        <LegalityBadge verdict={line.from.verdict} compact />
        <ArrowRight aria-hidden className="size-4 text-ops-muted" />
        {option ? (
          <>
            <span className="font-medium">
              {option.name}{' '}
              <span className="font-normal text-ops-muted">
                ({RANK_LABEL[option.rank as Rank] ?? option.rank})
              </span>
            </span>
            <span className="text-xs text-ops-muted">{SOURCE_LABEL[option.source]}</span>
            <LegalityBadge verdict={option.verdict} compact />
          </>
        ) : (
          <span className="text-ops-muted">Nobody legal found</span>
        )}
      </div>
      <p className="pl-7 text-xs text-ops-muted">{line.from.reason}</p>
      {line.options.length > 1 && (
        <label className="flex flex-wrap items-center gap-2 pl-7 text-xs text-ops-muted">
          Replacement
          <select
            value={choice}
            disabled={!editable || !included}
            onChange={(e) => onPick(Number(e.target.value))}
            className="max-w-full min-w-0 rounded border border-ops-border bg-ops-bg px-2 py-1 text-ops-text"
          >
            {line.options.map((o, i) => (
              <option key={o.crewId} value={i}>
                {o.name}, {SOURCE_LABEL[o.source]}, {o.verdict === 'LEGAL' ? 'legal' : 'warning'}
              </option>
            ))}
          </select>
        </label>
      )}
      {line.status === 'UNRESOLVED' && (
        <ul className="list-disc pl-12 text-xs text-ops-muted">
          {line.unresolvedOptions.map((o) => (
            <li key={o}>{o}</li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** Airline codes on a booking, for people who don't speak them. */
const REASON_TEXT: Record<string, string> = {
  UMNR: 'Child travelling alone',
  WCHR: 'Needs a wheelchair',
};

function PaxRow({
  line,
  editable,
  included,
  choice,
  onToggle,
  onPick,
}: {
  line: PaxLine;
  editable: boolean;
  included: boolean;
  choice: number;
  onToggle: () => void;
  onPick: (i: number) => void;
}) {
  const option = line.options[choice];
  return (
    <li className={`space-y-2 px-4 py-3 text-sm ${included ? '' : 'opacity-50'}`}>
      <div className="flex flex-wrap items-center gap-3">
        <Include line={line} editable={editable} included={included} onToggle={onToggle} />
        <span className="tabular w-6 text-right text-ops-muted">{line.priority}.</span>
        <span className="tabular font-medium">{line.locator}</span>
        <span>{line.passengers.map((x) => x.name).join(', ')}</span>
        {line.reasons.map((r) => (
          <span
            key={r}
            className="rounded-full border border-ops-border px-2 py-0.5 text-xs text-ops-muted"
          >
            {REASON_TEXT[r] ?? r}
          </span>
        ))}
        {line.split && (
          <span className="text-xs text-status-delayed">Party split across flights</span>
        )}
        {line.status === 'UNRESOLVED' && <Unresolved />}
      </div>
      <div className="flex flex-wrap items-center gap-3 pl-9">
        <JourneyText journey={line.from} />
        <ArrowRight aria-hidden className="size-4 text-ops-muted" />
        {option ? (
          <JourneyText journey={option} strong />
        ) : (
          <span>
            Nothing arrives within 24 h: offer a refund of{' '}
            {formatMoney(line.refundMinor, line.currency)} or a voucher of{' '}
            {formatMoney(line.voucherMinor, line.currency)}
          </span>
        )}
      </div>
      {line.options.length > 1 && (
        <label className="flex flex-wrap items-center gap-2 pl-9 text-xs text-ops-muted">
          Proposed flight
          <select
            value={choice}
            disabled={!editable || !included}
            onChange={(e) => onPick(Number(e.target.value))}
            className="max-w-full min-w-0 rounded border border-ops-border bg-ops-bg px-2 py-1 text-ops-text"
          >
            {line.options.map((o, i) => (
              <option key={o.legIds.join()} value={i}>
                {o.flights.map((f) => f.flightNo).join(' + ')}, arrives{' '}
                {ltz(o.arrival, timeZoneOf(o.flights.at(-1)?.destination ?? 'LOS'))}
              </option>
            ))}
          </select>
          <span>The passenger also sees the others as alternatives.</span>
        </label>
      )}
    </li>
  );
}

function JourneyText({ journey, strong = false }: { journey: RebookJourney; strong?: boolean }) {
  return (
    <span className={`tabular ${strong ? 'font-medium' : 'text-ops-muted'}`}>
      {journey.flights
        .map(
          (f) => `${f.flightNo} ${f.origin}–${f.destination} ${ltz(f.std, timeZoneOf(f.origin))}`,
        )
        .join(' + ')}
    </span>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import type { CrewMember, Pairing, RosterCheckResult } from '@/lib/api/types';
import { crewGet, crewSend, useCrewData } from '@/lib/crew-api';
import { ltz, RANK_LABEL, RANK_SHORT, type Rank } from '@/lib/crew-format';
import { formatDay } from '@/lib/format';
import { ErrorBox } from './crew-scheduler';
import { FindingsList } from './findings-list';
import { LegalityBadge } from './legality-badge';

const RANKS = Object.keys(RANK_LABEL) as Rank[];

/** Pairings with open seats this week; pick one and a rank to see who can legally take it. */
export function OpenPairings({
  from,
  to,
  rank,
  canEdit,
  onAssigned,
}: {
  from: string;
  to: string;
  rank: Rank | 'ALL';
  canEdit: boolean;
  onAssigned: () => void;
}) {
  const [state, reload] = useCrewData<Pairing[]>(
    `/api/v1/pairings?from=${from}&to=${to}&open=true`,
  );
  const [picked, setPicked] = useState<{ pairing: Pairing; rank: Rank } | null>(null);

  if (state.kind === 'loading') return <p className="text-sm text-ops-muted">Loading pairings…</p>;
  if (state.kind === 'error') return <ErrorBox message={state.message} onRetry={reload} />;
  const pairings = state.data.filter((p) => rank === 'ALL' || p.open[rank] > 0);
  if (pairings.length === 0) {
    return (
      <p className="rounded-xl border border-ops-border bg-ops-surface p-6 text-sm text-ops-muted">
        Every pairing this week is fully crewed. Try next week.
      </p>
    );
  }
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_420px]">
      <ul className="space-y-2">
        {pairings.map((p) => (
          <li key={p.id} className="rounded-xl border border-ops-border bg-ops-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="tabular font-semibold">
                  {p.code}{' '}
                  <span className="font-normal text-ops-muted">
                    · {formatDay(p.date)} · {p.aircraftTypes.join('/')}
                  </span>
                </p>
                <p className="tabular text-xs text-ops-muted">
                  {p.legs.map((l) => `${l.flightNo} ${l.origin}→${l.destination}`).join(' · ')}
                </p>
                <p className="tabular text-xs text-ops-muted">
                  Report {ltz(p.startAt)} · release {ltz(p.endAt)}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {RANKS.filter((r) => p.open[r] > 0).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setPicked({ pairing: p, rank: r })}
                    className={`tabular rounded-lg px-2.5 py-1 text-xs ring-1 ${
                      picked?.pairing.id === p.id && picked.rank === r
                        ? 'bg-brand-sky/15 ring-brand-sky'
                        : 'ring-ops-border hover:bg-ops-bg'
                    }`}
                  >
                    {p.open[r]} × {RANK_SHORT[r]} open
                  </button>
                ))}
              </div>
            </div>
          </li>
        ))}
      </ul>
      <aside aria-label="Candidates">
        {picked ? (
          <Candidates
            key={`${picked.pairing.id}-${picked.rank}`}
            pairing={picked.pairing}
            rank={picked.rank}
            canEdit={canEdit}
            onAssigned={() => {
              setPicked(null);
              reload();
              onAssigned();
            }}
          />
        ) : (
          <div className="rounded-xl border border-dashed border-ops-border p-6 text-sm text-ops-muted">
            Choose an open position to see every qualified crew member with their legality for it.
          </div>
        )}
      </aside>
    </div>
  );
}

interface Candidate {
  crew: CrewMember;
  check: RosterCheckResult | null;
  error?: string;
}

/** Dry-runs the pairing for each crew member of the rank and base, best first. */
function Candidates({
  pairing,
  rank,
  canEdit,
  onAssigned,
}: {
  pairing: Pairing;
  rank: Rank;
  canEdit: boolean;
  onAssigned: () => void;
}) {
  const [list, setList] = useState<Candidate[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      const crew = await crewGet<CrewMember[]>(`/api/v1/crew?rank=${rank}&base=${pairing.base}`);
      const qualified = crew.filter((c) =>
        pairing.aircraftTypes.every((t) => c.qualifications.includes(t)),
      );
      const results = await Promise.all(
        qualified.map(async (c): Promise<Candidate> => {
          try {
            return {
              crew: c,
              check: await crewSend<RosterCheckResult>('/api/v1/legality/check', {
                crewId: c.id,
                pairingId: pairing.id,
              }),
            };
          } catch (e) {
            return { crew: c, check: null, error: e instanceof Error ? e.message : 'Check failed' };
          }
        }),
      );
      const order = { LEGAL: 0, WARNING: 1, ILLEGAL: 2 } as const;
      const score = (c: Candidate) => (c.check?.proposed ? order[c.check.proposed.verdict] : 3);
      if (live) {
        setList(
          results.sort(
            (a, b) => score(a) - score(b) || a.crew.staffNo.localeCompare(b.crew.staffNo),
          ),
        );
      }
    })().catch((e: unknown) => {
      if (live) setMessage(e instanceof Error ? e.message : 'Could not load crew');
    });
    return () => {
      live = false;
    };
  }, [pairing, rank]);

  const assign = async (c: Candidate) => {
    setBusy(c.crew.id);
    setMessage(null);
    try {
      await crewSend('/api/v1/roster/assignments', { crewId: c.crew.id, pairingId: pairing.id });
      onAssigned();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Assignment refused');
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="sticky top-4 rounded-xl border border-ops-border bg-ops-surface p-5">
      <h2 className="font-semibold">
        {RANK_LABEL[rank]} for <span className="tabular">{pairing.code}</span>
      </h2>
      <p className="text-xs text-ops-muted">
        Qualified on {pairing.aircraftTypes.join('/')}, based at {pairing.base}. Dry run only until
        you assign.
      </p>
      {message && (
        <p role="alert" className="mt-3 text-sm text-status-cancelled">
          {message}
        </p>
      )}
      {!list && !message && (
        <p className="mt-4 text-sm text-ops-muted">Checking legality for each crew member…</p>
      )}
      {list && list.length === 0 && (
        <p className="mt-4 text-sm text-ops-muted">
          Nobody at {pairing.base} holds that type rating.
        </p>
      )}
      <ul className="mt-4 space-y-2">
        {list?.map((c) => {
          const p = c.check?.proposed;
          const breaks = c.check?.changed.filter((x) => x.to === 'ILLEGAL') ?? [];
          const verdict = breaks.length > 0 ? 'ILLEGAL' : p?.verdict;
          return (
            <li key={c.crew.id} className="rounded-lg bg-ops-bg p-3 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span>
                  {c.crew.name}{' '}
                  <span className="tabular text-xs text-ops-muted">{c.crew.staffNo}</span>
                </span>
                {verdict && <LegalityBadge verdict={verdict} compact />}
              </div>
              {c.error && <p className="text-xs text-status-cancelled">{c.error}</p>}
              {p && p.findings.length > 0 && <FindingsList findings={p.findings.slice(0, 2)} />}
              {breaks.length > 0 && (
                <p className="mt-1 text-xs text-status-cancelled">
                  Would make {breaks.map((b) => b.label).join(', ')} illegal.
                </p>
              )}
              {canEdit && verdict && verdict !== 'ILLEGAL' && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void assign(c)}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-brand-sky px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <UserPlus aria-hidden className="size-3.5" />{' '}
                  {busy === c.crew.id ? 'Assigning…' : 'Assign'}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

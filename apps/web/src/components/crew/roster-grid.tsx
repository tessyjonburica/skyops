'use client';

import { useState } from 'react';
import { Moon, ShieldAlert } from 'lucide-react';
import { addDays } from '@skyops/domain';
import type { CrewRoster, RosterDuty, RosterGrid } from '@/lib/api/types';
import { hhmm, hubDate, RANK_LABEL, RANK_SHORT } from '@/lib/crew-format';
import { formatDay } from '@/lib/format';
import { LegalityBadge, verdictTone } from './legality-badge';

/** Local hub dates a duty touches (a long-haul pairing spans several). */
function datesOf(d: RosterDuty): string[] {
  const first = hubDate(d.startAt);
  const last = hubDate(new Date(Date.parse(d.endAt) - 1));
  const out = [first];
  while (out.at(-1) !== last && out.length < 8) out.push(addDays(out.at(-1) as string, 1));
  return out;
}

const shortLabel = (d: RosterDuty) =>
  d.type === 'OFF'
    ? 'OFF'
    : d.type === 'STANDBY'
      ? 'SBY'
      : (d.legs[0]?.flightNo ?? d.pairingCode ?? 'Pairing');

/** Tooltip text: what the duty is and every reason it is not plain legal. */
const tooltip = (d: RosterDuty) => [d.label, ...d.findings.map((f) => `• ${f.message}`)].join('\n');

/** Calendar grid of crew × days. Each duty is a chip with its legality (icon + label). */
export function RosterGridView({
  grid,
  from,
  days,
  selectedId,
  onSelect,
}: {
  grid: RosterGrid;
  from: string;
  days: number;
  selectedId: string | null;
  onSelect: (crewId: string, duty: RosterDuty) => void;
}) {
  const dates = Array.from({ length: days }, (_, i) => addDays(from, i));
  if (grid.crew.length === 0) {
    return (
      <p className="rounded-xl border border-ops-border bg-ops-surface p-6 text-sm text-ops-muted">
        No crew of this rank yet. Reset the demo from Admin to load the seeded crew.
      </p>
    );
  }
  return (
    <>
      <DayList grid={grid} dates={dates} selectedId={selectedId} onSelect={onSelect} />
      <div className="overflow-x-auto rounded-xl border border-ops-border max-md:hidden">
        <table className="w-full min-w-[960px] border-collapse text-sm">
          <thead className="bg-ops-surface text-left text-xs text-ops-muted">
            <tr>
              <th scope="col" className="sticky left-0 z-10 bg-ops-surface px-3 py-2 font-medium">
                Crew
              </th>
              {dates.map((d) => (
                <th key={d} scope="col" className="tabular px-2 py-2 font-medium">
                  {formatDay(d)}
                </th>
              ))}
              <th
                scope="col"
                className="px-3 py-2 text-right font-medium"
                title="Flight time in the 28 days to the end of this week (limit 100h)"
              >
                28-day hours
              </th>
            </tr>
          </thead>
          <tbody>
            {grid.crew.map((row) => (
              <CrewRow
                key={row.crew.id}
                row={row}
                dates={dates}
                selectedId={selectedId}
                onSelect={onSelect}
              />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** The roster on a phone: one day at a time, everyone's duty under their name. */
function DayList({
  grid,
  dates,
  selectedId,
  onSelect,
}: {
  grid: RosterGrid;
  dates: string[];
  selectedId: string | null;
  onSelect: (crewId: string, duty: RosterDuty) => void;
}) {
  const [picked, setPicked] = useState(0);
  const date = dates[picked] ?? dates[0] ?? '';
  return (
    <div className="md:hidden">
      <div role="group" aria-label="Day" className="grid grid-cols-7 gap-1">
        {dates.map((d, i) => {
          const [weekday, day] = formatDay(d).split(' ');
          return (
            <button
              key={d}
              type="button"
              aria-pressed={i === picked}
              aria-label={formatDay(d)}
              onClick={() => setPicked(i)}
              className="rounded-lg py-2 text-xs text-ops-muted ring-1 ring-ops-border ring-inset aria-pressed:bg-role aria-pressed:text-role-ink"
              data-tone="crew"
            >
              {weekday}
              <span className="figure block text-base">{day}</span>
            </button>
          );
        })}
      </div>
      <ul className="mt-3 divide-y divide-ops-border rounded-xl border border-ops-border bg-ops-surface">
        {grid.crew.map((row) => {
          const duties = row.duties.filter((d) => datesOf(d).includes(date));
          return (
            <li
              key={row.crew.id}
              className="grid grid-cols-[minmax(0,1fr)_9.5rem] items-center gap-3 px-4 py-3"
            >
              <div>
                <p className="text-sm font-medium">{row.crew.name}</p>
                <p className="text-xs text-ops-muted">
                  {RANK_LABEL[row.crew.rank as keyof typeof RANK_LABEL]}, {row.crew.base}
                </p>
              </div>
              <div className="flex flex-col gap-1">
                {duties.length === 0 && <p className="text-xs text-ops-muted">Nothing planned</p>}
                {duties.map((d) => (
                  <DutyChip
                    key={d.assignmentId}
                    duty={d}
                    continues={datesOf(d)[0] !== date}
                    selected={d.assignmentId === selectedId}
                    onClick={() => onSelect(row.crew.id, d)}
                  />
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function CrewRow({
  row,
  dates,
  selectedId,
  onSelect,
}: {
  row: CrewRoster;
  dates: string[];
  selectedId: string | null;
  onSelect: (crewId: string, duty: RosterDuty) => void;
}) {
  const licence = row.crew.licenceExpiry;
  return (
    <tr className="border-t border-ops-border align-top">
      <th scope="row" className="sticky left-0 z-10 bg-ops-bg px-3 py-2 text-left font-normal">
        <div className="flex items-center gap-2">
          <span className="font-medium">{row.crew.name}</span>
          {row.verdict !== 'LEGAL' && <LegalityBadge verdict={row.verdict} compact />}
        </div>
        <div className="tabular mt-0.5 text-xs text-ops-muted">
          {RANK_SHORT[row.crew.rank as keyof typeof RANK_SHORT]} · {row.crew.staffNo} ·{' '}
          {row.crew.base} · {row.crew.qualifications.join('/')}
        </div>
        {licence < (dates.at(-1) ?? '') && (
          <div className="mt-0.5 flex items-center gap-1 text-xs text-status-cancelled">
            <ShieldAlert aria-hidden className="size-3" /> Licence expires {licence}
          </div>
        )}
      </th>
      {dates.map((date) => {
        const duties = row.duties.filter((d) => datesOf(d).includes(date));
        return (
          <td key={date} className="px-1.5 py-1.5">
            <div className="flex flex-col gap-1">
              {duties.map((d) => (
                <DutyChip
                  key={d.assignmentId}
                  duty={d}
                  continues={datesOf(d)[0] !== date}
                  selected={d.assignmentId === selectedId}
                  onClick={() => onSelect(row.crew.id, d)}
                />
              ))}
            </div>
          </td>
        );
      })}
      <td className="tabular px-3 py-2 text-right text-xs text-ops-muted">
        {hhmm(row.flightMinutes28d)}
      </td>
    </tr>
  );
}

function DutyChip({
  duty,
  continues,
  selected,
  onClick,
}: {
  duty: RosterDuty;
  continues: boolean;
  selected: boolean;
  onClick: () => void;
}) {
  if (duty.type === 'OFF') {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`flex w-full max-w-[9.5rem] items-center gap-1 rounded-md px-2 py-1 text-xs text-ops-muted ring-1 ring-ops-border ${
          selected ? 'ring-ops-accent' : ''
        }`}
      >
        <Moon aria-hidden className="size-3" /> Off
      </button>
    );
  }
  const delayed = duty.legs.some((l) => l.delayMinutes > 0);
  return (
    <button
      type="button"
      onClick={onClick}
      title={tooltip(duty)}
      aria-label={`${duty.label}, ${duty.verdict.toLowerCase()}${duty.findings[0] ? `: ${duty.findings[0].message}` : ''}`}
      className={`w-full max-w-[9.5rem] rounded-md border px-2 py-1.5 text-left text-xs ${
        duty.verdict === 'LEGAL' ? 'border-ops-border bg-ops-raised' : verdictTone(duty.verdict)
      } ${selected ? 'ring-2 ring-ops-accent' : ''}`}
    >
      <span className="tabular block font-semibold text-ops-text">
        {continues ? '↳ ' : ''}
        {shortLabel(duty)}
        {delayed && (
          <span className="ml-1 text-status-delayed">
            +{Math.max(...duty.legs.map((l) => l.delayMinutes))}′
          </span>
        )}
      </span>
      <span className="block truncate text-[11px] text-ops-muted">
        {duty.type === 'STANDBY' ? 'Standby LOS' : duty.label}
      </span>
      {duty.verdict !== 'LEGAL' && (
        <span className="mt-0.5 block">
          <LegalityBadge verdict={duty.verdict} compact />
        </span>
      )}
    </button>
  );
}

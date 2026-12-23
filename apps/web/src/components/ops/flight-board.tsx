'use client';

import { Search } from 'lucide-react';
import type { LegStatus } from '@skyops/domain';
import { LegalityBadge } from '@/components/crew/legality-badge';
import { StatusBadge } from '@/components/status-badge';
import type { OpsLeg } from '@/lib/api/types';
import { cityOf } from '@/lib/airports';
import { lt } from '@/lib/ops-format';

export const STATUS_FILTERS: LegStatus[] = [
  'SCHEDULED',
  'DELAYED',
  'BOARDING',
  'DEPARTED',
  'AIRBORNE',
  'LANDED',
  'ARRIVED',
  'DIVERTED',
  'CANCELLED',
];

/** Shown as filled pills; every other status stays quiet so these are found at a glance. */
const NEEDS_ATTENTION: LegStatus[] = ['DELAYED', 'DIVERTED', 'CANCELLED'];

/**
 * The flight board: every flight of the day with times (local at origin, UTC in the tooltip),
 * status, gate, aircraft, load and crew legality. Filters live in the URL.
 */
export function FlightBoard({
  legs,
  selectedId,
  onSelect,
  statuses,
  onStatuses,
  query,
  onQuery,
}: {
  legs: OpsLeg[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  statuses: LegStatus[];
  onStatuses: (s: LegStatus[]) => void;
  query: string;
  onQuery: (q: string) => void;
}) {
  const q = query.trim().toUpperCase();
  const shown = legs.filter(
    (l) =>
      (statuses.length === 0 || statuses.includes(l.status as LegStatus)) &&
      (!q ||
        l.flightNo.includes(q) ||
        l.origin === q ||
        l.destination === q ||
        (l.tail ?? '').toUpperCase().includes(q)),
  );
  const count = (s: LegStatus) => legs.filter((l) => l.status === s).length;
  const filters = STATUS_FILTERS.filter((s) => count(s) > 0 || statuses.includes(s));
  const toggle = (s: LegStatus) =>
    onStatuses(statuses.includes(s) ? statuses.filter((x) => x !== s) : [...statuses, s]);

  return (
    <div className="flex min-h-0 flex-col xl:h-full">
      <div className="flex flex-wrap items-center gap-2 border-b border-ops-border p-3">
        <label className="relative min-w-52 flex-1">
          <span className="sr-only">Find a flight, airport or tail</span>
          <Search
            aria-hidden
            className="absolute left-2 top-1/2 size-4 -translate-y-1/2 text-ops-muted"
          />
          <input
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder="Search a flight, airport or aircraft"
            className="w-full rounded-lg border border-ops-border bg-ops-bg py-2 pl-8 pr-2 text-base sm:text-sm"
          />
        </label>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter by status">
          {filters.map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={statuses.includes(s)}
              onClick={() => toggle(s)}
              className="rounded-lg px-2.5 py-2 text-xs text-ops-muted ring-1 sm:py-1.5 ring-ops-border aria-pressed:bg-brand-sky aria-pressed:text-white"
            >
              {s.charAt(0) + s.slice(1).toLowerCase()} <span className="tabular">{count(s)}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <ul className="divide-y divide-ops-border md:hidden">
          {shown.map((l) => (
            <li key={l.id}>
              <FlightRow leg={l} selected={l.id === selectedId} onSelect={() => onSelect(l.id)} />
            </li>
          ))}
        </ul>
        <table className="hidden w-full md:table text-left text-sm">
          <thead className="sticky top-0 z-10 bg-ops-surface text-xs text-ops-muted">
            <tr>
              <th className="px-3 py-2 font-medium">Flight</th>
              <th className="px-2 py-2 font-medium">Route</th>
              <th className="px-2 py-2 font-medium whitespace-nowrap">Planned</th>
              <th className="px-2 py-2 font-medium">Now</th>
              <th className="px-2 py-2 font-medium">Status</th>
              <th className="px-2 py-2 font-medium">Gate</th>
              <th className="px-2 py-2 font-medium">Aircraft</th>
              <th className="px-2 py-2 font-medium">Seats sold</th>
              <th className="px-2 py-2 font-medium">Crew</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((l) => {
              const est = l.atd ?? l.etd;
              return (
                <tr
                  key={l.id}
                  onClick={() => onSelect(l.id)}
                  aria-selected={l.id === selectedId}
                  className="cursor-pointer border-t border-ops-border hover:bg-white/5 aria-selected:bg-brand-sky/15"
                >
                  <td className="tabular px-3 py-1.5 font-semibold">
                    <button
                      type="button"
                      className="hover:underline"
                      onClick={() => onSelect(l.id)}
                    >
                      {l.flightNo}
                    </button>
                  </td>
                  <td className="tabular px-2 py-1.5">
                    {l.origin}–{l.destination}
                  </td>
                  <td className="tabular px-2 py-1.5" title={`${l.std.slice(11, 16)}Z`}>
                    {lt(l.std, l.originTimeZone)}
                  </td>
                  <td
                    className={`tabular px-2 py-1.5 ${l.delayMin > 15 ? 'text-status-delayed' : ''}`}
                    title={est ? `${est.slice(11, 16)}Z` : undefined}
                  >
                    {est ? lt(est, l.originTimeZone) : '—'}
                    {l.delayMin > 0 && <span className="ml-1 text-xs">+{l.delayMin}</span>}
                  </td>
                  <td className="px-2 py-1.5">
                    <StatusBadge
                      status={l.status as LegStatus}
                      plain={!NEEDS_ATTENTION.includes(l.status as LegStatus)}
                    />
                  </td>
                  <td className="tabular px-2 py-1.5">
                    {l.gate ?? <span className="text-ops-muted">—</span>}
                  </td>
                  <td className="tabular whitespace-nowrap px-2 py-1.5 text-ops-muted">
                    {l.tail ?? '—'}
                  </td>
                  <td className="tabular px-2 py-1.5 text-ops-muted">
                    {l.booked}/{l.seatsTotal}
                  </td>
                  <td className="px-2 py-1.5">
                    {l.crewLegality ? (
                      <LegalityBadge
                        verdict={l.crewLegality}
                        compact
                        plain={l.crewLegality === 'LEGAL'}
                      />
                    ) : (
                      <span className="text-xs text-ops-muted">None</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {shown.length === 0 && (
          <p className="p-6 text-center text-sm text-ops-muted">
            No flights match. Clear the filters or pick another day.
          </p>
        )}
      </div>
    </div>
  );
}

/** One flight on a phone: where it goes and how it is doing, without a table to scroll. */
function FlightRow({
  leg: l,
  selected,
  onSelect,
}: {
  leg: OpsLeg;
  selected: boolean;
  onSelect: () => void;
}) {
  const est = l.atd ?? l.etd;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={selected || undefined}
      className="grid w-full grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-4 py-3 text-left text-sm hover:bg-white/5 aria-[current=true]:bg-brand-sky/15"
    >
      <span className="font-medium">
        {cityOf(l.origin)} to {cityOf(l.destination)}
      </span>
      <span className="tabular text-right">
        {lt(l.std, l.originTimeZone)}
        {est && l.delayMin > 0 && (
          <span className="text-status-delayed"> now {lt(est, l.originTimeZone)}</span>
        )}
      </span>
      <span className="text-xs text-ops-muted">
        <span className="tabular">{l.flightNo}</span> · {l.gate ? `Gate ${l.gate}` : 'No gate'} ·{' '}
        {l.booked} of {l.seatsTotal} seats sold
      </span>
      <span className="flex justify-end gap-2">
        {l.crewLegality && l.crewLegality !== 'LEGAL' && (
          <LegalityBadge verdict={l.crewLegality} compact />
        )}
        <StatusBadge
          status={l.status as LegStatus}
          plain={!NEEDS_ATTENTION.includes(l.status as LegStatus)}
        />
      </span>
    </button>
  );
}

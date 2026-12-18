import type { LegalityFinding, Verdict } from '@/lib/api/types';
import { hhmm } from '@/lib/crew-format';
import { LegalityBadge } from './legality-badge';

const RULE_LABEL: Record<string, string> = {
  FLIGHT_TIME: 'Flight time per duty',
  FDP: 'Flight duty period',
  REST: 'Rest before duty',
  WEEKLY_REST: '30h off in 168h',
  CUMULATIVE_FDP: 'Cumulative duty',
  CUMULATIVE_FLIGHT_TIME: 'Cumulative flight time',
  QUALIFICATION: 'Type rating',
  LICENCE: 'Licence / medical',
  OVERLAP: 'Overlapping duty',
  DAY_OFF: 'Rostered day off',
  INVALID_DUTY: 'Invalid duty',
};

const NUMBERS = new Set([
  'FLIGHT_TIME',
  'FDP',
  'REST',
  'WEEKLY_REST',
  'CUMULATIVE_FDP',
  'CUMULATIVE_FLIGHT_TIME',
]);

/** The engine's reasons: rule, verdict, plain sentence and the numbers. */
export function FindingsList({ findings }: { findings: LegalityFinding[] }) {
  return (
    <ul className="mt-2 space-y-2">
      {findings.map((f, i) => (
        <li key={`${f.rule}-${i}`} className="rounded-lg bg-ops-bg px-3 py-2 text-sm">
          <div className="flex items-center justify-between gap-2 text-xs text-ops-muted">
            <span>{RULE_LABEL[f.rule] ?? f.rule}</span>
            <LegalityBadge verdict={f.verdict as Verdict} compact />
          </div>
          <p className="mt-1">{f.message}</p>
          {NUMBERS.has(f.rule) && (
            <p className="tabular mt-0.5 text-xs text-ops-muted">
              {hhmm(f.actualMinutes)} vs {hhmm(f.limitMinutes)}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

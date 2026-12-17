import type { Metadata } from 'next';
import type { LegStatus } from '@skyops/domain';
import { StatusBadge } from '@/components/status-badge';

export const metadata: Metadata = { title: 'Ops control centre' };

const kpis = [
  { label: 'On-time performance', value: '—' },
  { label: 'Delayed today', value: '—' },
  { label: 'Cancelled today', value: '—' },
  { label: 'Average delay', value: '—' },
  { label: 'Load factor', value: '—' },
  { label: 'Passengers affected', value: '—' },
];

const statuses: LegStatus[] = [
  'SCHEDULED',
  'BOARDING',
  'AIRBORNE',
  'DELAYED',
  'DIVERTED',
  'ARRIVED',
  'CANCELLED',
];

export default function OpsPage() {
  return (
    <main className="flex-1 space-y-6 p-6">
      <section
        aria-label="Key figures"
        className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6"
      >
        {kpis.map((k) => (
          <div key={k.label} className="rounded-xl border border-ops-border bg-ops-surface p-4">
            <p className="text-xs text-ops-muted">{k.label}</p>
            <p className="tabular mt-2 text-2xl">{k.value}</p>
          </div>
        ))}
      </section>

      <section className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="flex min-h-96 items-center justify-center rounded-xl border border-ops-border bg-ops-surface text-ops-muted">
          Live map around Lagos · Phase 3
        </div>
        <div className="rounded-xl border border-ops-border bg-ops-surface p-4">
          <h2 className="text-sm font-semibold">Flight status legend</h2>
          <ul className="mt-4 flex flex-wrap gap-2">
            {statuses.map((s) => (
              <li key={s}>
                <StatusBadge status={s} />
              </li>
            ))}
          </ul>
        </div>
      </section>
    </main>
  );
}

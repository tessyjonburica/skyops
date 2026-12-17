import type { Metadata } from 'next';
import { ComingSoon } from '@/components/coming-soon';

export const metadata: Metadata = { title: 'Crew scheduling' };

export default function CrewPage() {
  return (
    <ComingSoon title="Crew scheduling" phase={2}>
      <p>A roster grid of crew by day, with a legality badge on every duty.</p>
      <p>
        The legality engine already works:{' '}
        <code className="tabular">POST /api/v1/legality/check</code> explains whether a duty breaks
        flight time, duty period, rest or cumulative limits.
      </p>
    </ComingSoon>
  );
}

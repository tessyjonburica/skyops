import type { Metadata } from 'next';
import { Suspense } from 'react';
import { TurnaroundGantt } from '@/components/ops/turnaround-gantt';

export const metadata: Metadata = { title: 'Turnarounds · Ops' };

export default function TurnaroundsPage() {
  return (
    <Suspense>
      <TurnaroundGantt />
    </Suspense>
  );
}

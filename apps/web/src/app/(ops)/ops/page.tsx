import type { Metadata } from 'next';
import { Suspense } from 'react';
import { OpsCentre } from '@/components/ops/ops-centre';

export const metadata: Metadata = { title: 'Ops control centre' };

export default function OpsPage() {
  return (
    <Suspense>
      <OpsCentre />
    </Suspense>
  );
}

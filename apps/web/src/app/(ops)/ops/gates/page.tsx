import type { Metadata } from 'next';
import { Suspense } from 'react';
import { GateBoard } from '@/components/ops/gate-board';

export const metadata: Metadata = { title: 'Gates · Ops' };

export default function GatesPage() {
  return (
    <Suspense>
      <GateBoard />
    </Suspense>
  );
}

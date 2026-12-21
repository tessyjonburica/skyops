import type { Metadata } from 'next';
import { Suspense } from 'react';
import { PlanReview } from '@/components/ops/plan-review';

export const metadata: Metadata = { title: 'Recovery plan · Ops' };

export default function RecoveryPlanPage() {
  return (
    <Suspense>
      <PlanReview />
    </Suspense>
  );
}

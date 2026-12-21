import type { Metadata } from 'next';
import { RecoveryList } from '@/components/ops/recovery-list';

export const metadata: Metadata = { title: 'Recovery · Ops' };

export default function RecoveryPage() {
  return <RecoveryList />;
}

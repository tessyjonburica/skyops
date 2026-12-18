import type { Metadata } from 'next';
import { CrewScheduler } from '@/components/crew/crew-scheduler';

export const metadata: Metadata = { title: 'Crew scheduling' };

export default function CrewPage() {
  return <CrewScheduler />;
}

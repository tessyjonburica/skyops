import type { Metadata } from 'next';
import { ComingSoon } from '@/components/coming-soon';

export const metadata: Metadata = { title: 'Admin' };

export default function AdminPage() {
  return (
    <ComingSoon title="Admin" phase={1}>
      <p>Fleet, airports, routes, rule sets, users, and a button to reset the demo data.</p>
    </ComingSoon>
  );
}

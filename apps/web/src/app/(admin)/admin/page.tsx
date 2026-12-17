import type { Metadata } from 'next';
import { DemoReset } from '@/components/admin/demo-reset';
import { StaffShell } from '@/components/staff-shell';

export const metadata: Metadata = { title: 'Admin' };

export default function AdminPage() {
  return (
    <StaffShell
      title="Admin"
      intro="Fleet, airports, routes, rule sets and users arrive in later phases."
    >
      <DemoReset />
    </StaffShell>
  );
}

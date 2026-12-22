import type { Metadata } from 'next';
import { DemoReset } from '@/components/admin/demo-reset';
import { StaffShell } from '@/components/staff-shell';

export const metadata: Metadata = { title: 'Admin' };

export default function AdminPage() {
  return (
    <StaffShell
      area="Admin"
      title="Admin"
      intro="Look after the shared demo. The business clock in the header is yours to change too."
    >
      <DemoReset />
    </StaffShell>
  );
}

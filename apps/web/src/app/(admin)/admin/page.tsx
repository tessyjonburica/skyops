import type { Metadata } from 'next';
import { DemoReset } from '@/components/admin/demo-reset';
import { PageGuide } from '@/components/page-guide';
import { StaffShell } from '@/components/staff-shell';

export const metadata: Metadata = { title: 'Admin' };

export default function AdminPage() {
  return (
    <StaffShell area="Admin" tone="admin" title="Admin">
      <PageGuide name="admin" className="mb-6" />
      <DemoReset />
    </StaffShell>
  );
}

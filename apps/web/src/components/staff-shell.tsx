import { StaffHeader } from '@/components/staff-header';
import type { RoleTone } from '@/lib/demo-roles';

/** Dark header and body for simple staff pages, such as admin: ops tokens only. */
export function StaffShell({
  area,
  tone,
  title,
  intro,
  children,
}: {
  area: string;
  tone: RoleTone;
  title: string;
  intro?: string;
  children: React.ReactNode;
}) {
  return (
    <main className="on-dark flex-1 bg-ops-bg text-ops-text">
      <StaffHeader area={area} tone={tone} />
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <h1 className="display text-3xl">{title}</h1>
        {intro && <p className="mt-2 text-ops-muted">{intro}</p>}
        <div className="mt-8">{children}</div>
      </div>
    </main>
  );
}

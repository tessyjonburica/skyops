import { StaffHeader } from '@/components/staff-header';

/** Crew scheduling sits on the dark operations side. */
export default function CrewLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="on-dark flex min-h-full flex-1 flex-col bg-ops-bg text-ops-text">
      <StaffHeader area="Crew" tone="crew" />
      {children}
    </div>
  );
}

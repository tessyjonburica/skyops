import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DemoLink } from '@/components/demo-link';
import { DEMO_ROLES } from '@/lib/demo-roles';

export const metadata: Metadata = { title: 'Opening the demo', robots: { index: false } };
export const generateStaticParams = () => DEMO_ROLES.map(({ slug }) => ({ role: slug }));

/** A link to share: `/demo/ops` opens the control centre, already signed in. */
export default async function DemoRolePage({ params }: PageProps<'/demo/[role]'>) {
  const { role: slug } = await params;
  const found = DEMO_ROLES.find((r) => r.slug === slug);
  if (!found) notFound();
  return <DemoLink role={found.role} />;
}

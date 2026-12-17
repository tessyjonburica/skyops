import Link from 'next/link';

export function ComingSoon({
  title,
  phase,
  children,
}: {
  title: string;
  phase: number;
  children: React.ReactNode;
}) {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-16">
      <Link href="/" className="text-sm text-brand-sky hover:underline">
        ← SkyOps home
      </Link>
      <h1 className="mt-6 text-3xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 text-sm font-medium text-brand-sunrise">Arrives in Phase {phase}</p>
      <div className="mt-6 space-y-3 text-base leading-relaxed text-light-text/80">{children}</div>
    </main>
  );
}

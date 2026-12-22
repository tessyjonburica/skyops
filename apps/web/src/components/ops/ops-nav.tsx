'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';

const TABS = [
  { href: '/ops', label: 'Control centre' },
  { href: '/ops/gates', label: 'Gates' },
  { href: '/ops/turnarounds', label: 'Turnarounds' },
  { href: '/ops/recovery', label: 'Recovery' },
];

/** Ops sections; the day in the URL comes along. */
export function OpsNav() {
  const pathname = usePathname();
  const date = useSearchParams().get('date');
  return (
    <nav aria-label="Ops sections" className="flex gap-0.5 text-sm">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={date ? `${t.href}?date=${date}` : t.href}
          aria-current={
            pathname === t.href || (t.href !== '/ops' && pathname.startsWith(`${t.href}/`))
              ? 'page'
              : undefined
          }
          className="rounded-lg px-3 py-1.5 whitespace-nowrap text-ops-muted hover:bg-ops-raised hover:text-ops-text aria-[current=page]:bg-ops-raised aria-[current=page]:font-semibold aria-[current=page]:text-ops-text"
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

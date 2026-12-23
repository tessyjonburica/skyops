'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { DoorOpen, LifeBuoy, Radar, Timer } from 'lucide-react';

const TABS = [
  { href: '/ops', label: 'Control centre', icon: Radar },
  { href: '/ops/gates', label: 'Gates', icon: DoorOpen },
  { href: '/ops/turnarounds', label: 'Turnarounds', icon: Timer },
  { href: '/ops/recovery', label: 'Recovery', icon: LifeBuoy },
];

/** Ops sections, all four in view on a phone; the day in the URL comes along. */
export function OpsNav() {
  const pathname = usePathname();
  const date = useSearchParams().get('date');
  return (
    <nav aria-label="Ops sections" className="grid grid-cols-4 gap-1 text-xs sm:flex sm:text-sm">
      {TABS.map((t) => (
        <Link
          key={t.href}
          href={date ? `${t.href}?date=${date}` : t.href}
          aria-current={
            pathname === t.href || (t.href !== '/ops' && pathname.startsWith(`${t.href}/`))
              ? 'page'
              : undefined
          }
          className="flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-center whitespace-nowrap text-ops-muted hover:bg-ops-raised hover:text-ops-text aria-[current=page]:bg-role aria-[current=page]:font-semibold aria-[current=page]:text-role-ink sm:flex-row sm:gap-2 sm:px-3"
        >
          <t.icon aria-hidden className="size-4" />
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

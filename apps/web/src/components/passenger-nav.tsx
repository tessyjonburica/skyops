'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  { href: '/search', label: 'Book', on: /^\/(search|seats|checkout)/ },
  { href: '/manage', label: 'Manage booking', on: /^\/(manage|booking)/ },
  { href: '/#how-it-works', label: 'How it works', on: /^$/, wide: true },
];

export function PassengerNav() {
  return <PassengerNavLinks pathname={usePathname()} />;
}

/** The links alone, also shown while the current page is still unknown. */
export function PassengerNavLinks({ pathname = '' }: { pathname?: string }) {
  return (
    <nav aria-label="Main" className="flex gap-5 text-sm font-medium">
      {LINKS.map((l) => (
        <Link
          key={l.href}
          href={l.href}
          aria-current={l.on.test(pathname) ? 'page' : undefined}
          className={`border-b-2 border-transparent py-1.5 whitespace-nowrap text-white/80 hover:text-white aria-[current=page]:border-brand-sunrise aria-[current=page]:text-white ${'wide' in l ? 'max-sm:hidden' : ''}`}
        >
          {l.label}
        </Link>
      ))}
    </nav>
  );
}

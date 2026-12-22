import Link from 'next/link';

/**
 * The SkyOps mark: the rings of an adire cloth, which are also range rings on a radar, with a
 * tail fin where the sweep would be. The rings take the text colour; the fin is always sunrise.
 */
export function Mark({ className = 'size-7' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={className}>
      <g fill="none" stroke="currentColor" strokeWidth="3">
        <path d="M16.4 2.5a13.5 13.5 0 1 0 13.1 13.1" />
        <path d="M14.6 9.1a7 7 0 1 0 8.3 8.3" />
      </g>
      <path d="M14.2 17.8 20.6 2.4h8.2l-5.2 15.4z" className="fill-brand-sunrise" />
    </svg>
  );
}

/** Mark and name, linking home. `area` names the staff tool, such as "Control". */
export function Lockup({ area }: { area?: string }) {
  return (
    <Link href="/" className="inline-flex items-center gap-2 whitespace-nowrap">
      <Mark />
      <span className="display text-lg">SkyOps</span>
      {area && <span className="text-ops-muted sm:text-lg">{area}</span>}
    </Link>
  );
}

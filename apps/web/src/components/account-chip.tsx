'use client';

import Link from 'next/link';
import { LogIn, LogOut, UserRound } from 'lucide-react';
import { signOut, useSession } from '@/lib/session';

const ROLE_LABEL = {
  PASSENGER: 'Passenger',
  AGENT: 'Agent',
  CREW_SCHEDULER: 'Crew scheduler',
  OPS_CONTROLLER: 'Ops controller',
  ADMIN: 'Admin',
} as const;

/** "Signed in as …" with sign-out, or a sign-in link. Works on dark (navy) headers. */
export function AccountChip() {
  const session = useSession();
  if (!session) {
    return (
      <Link
        href="/login"
        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm text-white/80 ring-1 ring-white/25 hover:bg-white/10"
      >
        <LogIn aria-hidden className="size-4" /> Sign in
      </Link>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 text-sm text-white/80">
      <UserRound aria-hidden className="size-4" />
      <span>
        {session.user.displayName}
        <span className="text-white/50"> · {ROLE_LABEL[session.user.role]}</span>
      </span>
      <button
        type="button"
        onClick={signOut}
        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 ring-1 ring-white/25 hover:bg-white/10"
      >
        <LogOut aria-hidden className="size-3.5" /> Sign out
      </button>
    </span>
  );
}

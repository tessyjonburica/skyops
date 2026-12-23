'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, ChevronDown, Loader2, LogIn, LogOut, UsersRound } from 'lucide-react';
import { wakeApi } from '@/lib/api';
import { DEMO_ROLES, demoName, demoRole } from '@/lib/demo-roles';
import { signOut, useSession } from '@/lib/session';
import { useEnterAs, useSlowAction, useSwitchArrival } from '@/lib/switch-role';
import { useHydrated } from '@/lib/use-hydrated';
import { SwitchNotice } from './switch-notice';

/**
 * Who you are, and a menu to become someone else: every role of the demo is one click away on every
 * page. Works on dark (navy) headers.
 */
export function AccountChip() {
  // The path is only known in the browser, so the rest of the page prerenders without the menu.
  return (
    <Suspense>
      <RoleMenu />
    </Suspense>
  );
}

function RoleMenu() {
  const hydrated = useHydrated();
  const session = useSession();
  const enterAs = useEnterAs();
  const { busy, run, ...notice } = useSlowAction();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useSwitchArrival();

  useEffect(() => {
    if (!open) return;
    wakeApi();
    const onPointer = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const current = session ? demoRole(session.user.role) : null;
  const Icon = current?.icon ?? UsersRound;

  return (
    <div ref={box} className={`relative text-sm ${hydrated ? '' : 'invisible'}`}>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-label={
          session && current
            ? `Switch role. You are ${session.user.displayName}, ${current.label}`
            : 'Choose a role'
        }
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 whitespace-nowrap text-white/85 ring-1 ring-white/25 hover:bg-white/10"
      >
        {busy ? (
          <Loader2 aria-hidden className="size-4 animate-spin" />
        ) : (
          <Icon aria-hidden className="size-4" />
        )}
        {session && current ? (
          <span>
            <span className="max-sm:hidden">{session.user.displayName} · </span>
            {current.label}
          </span>
        ) : (
          'Choose a role'
        )}
        <ChevronDown aria-hidden className={`size-4 transition ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="on-dark absolute right-0 z-50 mt-2 w-80 rounded-xl border border-ops-border bg-ops-surface p-2 text-ops-text shadow-2xl max-sm:fixed max-sm:inset-x-4 max-sm:w-auto">
          <p className="px-2 pt-1 pb-2 text-xs text-ops-muted">
            See the demo as someone else. Each role stays where you left it.
          </p>
          <ul aria-label="Demo roles">
            {DEMO_ROLES.map(({ role, slug, label, short, icon: RoleIcon }) => {
              const active = role === session?.user.role;
              return (
                <li key={role}>
                  <button
                    type="button"
                    aria-current={active || undefined}
                    disabled={busy !== null}
                    onClick={() =>
                      void run(role, async () => {
                        await enterAs(role);
                        setOpen(false);
                      })
                    }
                    className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-white/10 disabled:opacity-60 aria-[current=true]:bg-white/5"
                  >
                    <span
                      aria-hidden
                      data-tone={slug}
                      className="grid size-9 shrink-0 place-items-center rounded-lg bg-role text-role-ink"
                    >
                      <RoleIcon className="size-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">
                        {label}
                        <span className="font-normal text-ops-muted"> · {demoName(role)}</span>
                      </span>
                      <span className="block text-xs text-ops-muted">{short}</span>
                    </span>
                    {busy === role ? (
                      <Loader2 aria-hidden className="size-4 shrink-0 animate-spin" />
                    ) : (
                      active && <Check aria-hidden className="size-4 shrink-0" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="mt-2 border-t border-ops-border pt-2">
            {session ? (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  signOut();
                }}
                className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-white/10"
              >
                <LogOut aria-hidden className="size-5 shrink-0" /> Sign out
              </button>
            ) : (
              <Link
                href="/login"
                className="flex w-full items-center gap-3 rounded-lg px-2 py-2 hover:bg-white/10"
              >
                <LogIn aria-hidden className="size-5 shrink-0" /> Sign in with email
              </Link>
            )}
          </div>
        </div>
      )}
      <SwitchNotice {...notice} />
    </div>
  );
}

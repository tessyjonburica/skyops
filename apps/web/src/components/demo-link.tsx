'use client';

import { useEffect, useEffectEvent, useRef } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { demoRole, type Role } from '@/lib/demo-roles';
import { useEnterAs, useSlowAction } from '@/lib/switch-role';
import { SwitchNotice } from './switch-notice';

/** Signs the visitor in as `role` and opens its home page, in place of this one. */
export function DemoLink({ role }: { role: Role }) {
  const { label, home } = demoRole(role);
  const enterAs = useEnterAs();
  const { run, slow, error } = useSlowAction();
  const started = useRef(false);
  const enter = () => run(role, () => enterAs(role, home, { replace: true }));
  const onOpen = useEffectEvent(() => void enter());
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    onOpen();
  }, []);

  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 bg-brand-navy p-6 text-center text-white">
      {!error && <Loader2 aria-hidden className="size-6 animate-spin text-brand-sunrise" />}
      <h1 className="text-xl font-semibold">Opening SkyOps as the {label.toLowerCase()}</h1>
      {error && (
        <div className="flex flex-wrap justify-center gap-3 text-sm font-semibold">
          <button
            type="button"
            onClick={() => void enter()}
            className="rounded-xl bg-brand-sky px-5 py-2.5"
          >
            Try again
          </button>
          <Link href="/" className="rounded-xl px-5 py-2.5 ring-1 ring-white/30 hover:bg-white/10">
            Go to the start page
          </Link>
        </div>
      )}
      <SwitchNotice slow={slow} error={error} />
    </main>
  );
}

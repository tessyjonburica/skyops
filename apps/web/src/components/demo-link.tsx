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
    <main className="flex flex-1 flex-col items-center justify-center gap-4 on-dark bg-brand-indigo p-6 text-center text-white">
      {!error && <Loader2 aria-hidden className="size-6 animate-spin text-brand-sunrise" />}
      <h1 className="display text-2xl">Opening SkyOps as the {label.toLowerCase()}</h1>
      {error && (
        <div className="flex flex-wrap justify-center gap-3 text-sm font-semibold">
          <button type="button" onClick={() => void enter()} className="btn btn-primary">
            Try again
          </button>
          <Link href="/" className="btn btn-quiet">
            Go to the start page
          </Link>
        </div>
      )}
      <SwitchNotice slow={slow} error={error} />
    </main>
  );
}

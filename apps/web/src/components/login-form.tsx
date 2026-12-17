'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CircleAlert, LogIn } from 'lucide-react';
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from '@skyops/domain';
import { HOME_BY_ROLE, signIn } from '@/lib/session';

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = async (e: string, p: string) => {
    setBusy(true);
    setError(null);
    try {
      const session = await signIn(e, p);
      router.push(HOME_BY_ROLE[session.user.role]);
    } catch (err) {
      setError(
        err instanceof TypeError
          ? 'We could not reach SkyOps. It may still be starting up.'
          : err instanceof Error
            ? err.message
            : 'Sign-in failed.',
      );
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-6 rounded-2xl bg-white p-6 shadow-lg ring-1 ring-brand-navy/10 sm:grid-cols-2">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void go(email, password);
        }}
      >
        <h2 className="font-semibold">Your account</h2>
        <label className="block text-sm">
          <span className="font-medium">Email</span>
          <input
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded-lg border border-brand-navy/20 px-3 py-2"
          />
        </label>
        <label className="block text-sm">
          <span className="font-medium">Password</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded-lg border border-brand-navy/20 px-3 py-2"
          />
        </label>
        {error && (
          <p role="alert" className="flex items-center gap-2 text-sm text-status-cancelled">
            <CircleAlert aria-hidden className="size-4" /> {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-xl bg-brand-sky px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
        >
          <LogIn aria-hidden className="size-4" /> {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>

      <div>
        <h2 className="font-semibold">Demo logins</h2>
        <p className="mt-1 text-sm text-light-text/70">
          Shared accounts, reset every night. Password{' '}
          <code className="tabular rounded bg-light-bg px-1">{DEMO_PASSWORD}</code>
        </p>
        <ul className="mt-3 space-y-2">
          {DEMO_ACCOUNTS.map((a) => (
            <li key={a.email}>
              <button
                type="button"
                disabled={busy}
                onClick={() => void go(a.email, DEMO_PASSWORD)}
                className="flex w-full items-center justify-between rounded-xl border border-brand-navy/10 px-4 py-2.5 text-left text-sm hover:border-brand-sky/50 hover:bg-brand-sky/5 disabled:opacity-50"
              >
                <span>
                  <span className="font-medium">{a.displayName}</span>
                  <span className="tabular block text-xs text-light-text/60">{a.email}</span>
                </span>
                <span className="text-xs font-medium text-brand-sky">
                  {a.role.replace('_', ' ')}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

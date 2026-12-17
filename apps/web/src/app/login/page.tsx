import type { Metadata } from 'next';
import Link from 'next/link';
import { LoginForm } from '@/components/login-form';

export const metadata: Metadata = { title: 'Sign in' };

export default function LoginPage() {
  return (
    <main className="flex-1">
      <section className="bg-brand-navy pb-24 text-white">
        <div className="mx-auto max-w-3xl px-4 pt-6 sm:px-6">
          <Link
            href="/"
            className="tabular text-sm tracking-widest text-brand-sunrise hover:underline"
          >
            SKYOPS AIR
          </Link>
          <h1 className="mt-6 text-3xl font-semibold tracking-tight">Sign in</h1>
          <p className="mt-2 text-white/70">
            Use a demo login to explore SkyOps as any role. Booking a flight needs no account.
          </p>
        </div>
      </section>
      <div className="mx-auto -mt-16 max-w-3xl px-4 pb-16 sm:px-6">
        <LoginForm />
      </div>
    </main>
  );
}

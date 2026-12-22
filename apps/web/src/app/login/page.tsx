import type { Metadata } from 'next';
import { LoginForm } from '@/components/login-form';
import { PassengerShell } from '@/components/passenger-shell';

export const metadata: Metadata = { title: 'Sign in' };

export default function LoginPage() {
  return (
    <PassengerShell
      title="Sign in"
      intro="Use a demo login to explore SkyOps as any role. Booking a flight needs no account."
      width="max-w-3xl"
    >
      <LoginForm />
    </PassengerShell>
  );
}

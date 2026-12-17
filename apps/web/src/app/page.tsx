import Link from 'next/link';
import { AccountChip } from '@/components/account-chip';
import { PlaneTakeoff, Radar, ShieldCheck, Ticket, Users, type LucideIcon } from 'lucide-react';

const roles: Array<{ href: string; title: string; body: string; icon: LucideIcon }> = [
  {
    href: '/search',
    title: 'Passenger',
    body: 'Search flights, pick a seat, book, check in and get rebooked when things go wrong.',
    icon: PlaneTakeoff,
  },
  {
    href: '/agent',
    title: 'Reservations agent',
    body: 'Find any booking by reference, change or cancel it, issue refunds and vouchers.',
    icon: Ticket,
  },
  {
    href: '/crew',
    title: 'Crew scheduler',
    body: 'Build rosters and see exactly why a pilot is legal, close to a limit, or illegal.',
    icon: Users,
  },
  {
    href: '/ops',
    title: 'Ops controller',
    body: 'Watch the network live, manage gates and turnarounds, approve recovery plans.',
    icon: Radar,
  },
  {
    href: '/admin',
    title: 'Admin',
    body: 'Fleet, airports, routes, rule sets, users and the demo reset.',
    icon: ShieldCheck,
  },
];

export default function Home() {
  return (
    <main className="flex-1">
      <section className="bg-brand-navy text-white">
        <div className="mx-auto max-w-5xl px-6 py-20">
          <div className="flex items-center justify-between gap-4">
            <p className="tabular text-sm tracking-widest text-brand-sunrise">SKYOPS AIR · LOS</p>
            <AccountChip />
          </div>
          <h1 className="mt-4 max-w-3xl text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
            A working airline platform, from booking to bad-weather recovery.
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-white/75">
            Passengers book flights. Crew are rostered within duty and rest limits. An operations
            control centre watches the network live. When a flight is delayed, SkyOps proposes a
            full recovery plan, and a controller approves it in one click.
          </p>
          <div className="mt-8 flex flex-wrap gap-3 text-sm">
            <Link
              href="/search"
              className="rounded-xl bg-brand-sky px-5 py-2.5 font-semibold text-white"
            >
              Book a flight
            </Link>
            <Link
              href="/manage"
              className="rounded-xl px-5 py-2.5 font-semibold text-white ring-1 ring-white/30 hover:bg-white/10"
            >
              Manage booking
            </Link>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-6 py-14">
        <h2 className="text-xl font-semibold">Explore it as any role</h2>
        <p className="mt-1 text-light-text/70">
          Each role has its own demo login and its own view.
        </p>
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {roles.map(({ href, title, body, icon: Icon }) => (
            <li key={href}>
              <Link
                href={href}
                className="group block h-full rounded-2xl border border-brand-navy/10 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:border-brand-sky/40 hover:shadow-md"
              >
                <Icon aria-hidden className="size-6 text-brand-sky" />
                <h3 className="mt-4 font-semibold group-hover:text-brand-sky">{title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-light-text/70">{body}</p>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <footer className="mx-auto w-full max-w-5xl px-6 pb-10 text-xs text-light-text/50">
        SkyOps Air is a fictional airline for a portfolio project. Its schedule is modelled on real
        routes from Lagos; it is not affiliated with any airline.
      </footer>
    </main>
  );
}

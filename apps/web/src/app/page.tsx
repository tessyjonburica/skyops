import Link from 'next/link';
import { AccountChip } from '@/components/account-chip';
import { DemoEntry, RoleCards, StartTourButton } from '@/components/landing/demo-entry';

export default function Home() {
  return (
    <DemoEntry>
      <main className="flex-1">
        <section className="bg-brand-navy text-white">
          <div className="mx-auto max-w-5xl px-6 py-20">
            <div className="flex items-center justify-between gap-4">
              <p className="tabular text-sm tracking-widest text-brand-sunrise">SKYOPS AIR · LOS</p>
              <AccountChip />
            </div>
            <h1 className="mt-4 max-w-3xl text-4xl font-semibold leading-tight tracking-tight sm:text-5xl">
              A working airline platform, from booking to disruption recovery.
            </h1>
            <p className="mt-6 max-w-2xl text-lg leading-relaxed text-white/75">
              Passengers book flights. Crew are rostered within duty and rest limits. An operations
              control centre watches the network live. When a flight is cancelled or badly delayed,
              SkyOps proposes a full recovery plan, and a controller approves it in one click.
            </p>
            <div className="mt-8 flex flex-wrap gap-3 text-sm">
              <StartTourButton />
              <Link
                href="/search"
                className="rounded-xl px-5 py-2.5 font-semibold text-white ring-1 ring-white/30 hover:bg-white/10"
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
            <p className="mt-4 text-sm text-white/60">
              The tour takes about three minutes: book a flight, break the day, approve the
              recovery, and see it as the passenger.
            </p>
          </div>
        </section>

        <section className="mx-auto max-w-5xl px-6 py-14">
          <h2 className="text-xl font-semibold">Or explore it as any role</h2>
          <p className="mt-1 text-light-text/70">
            One click signs you in with that role&apos;s demo account. Nothing to register.
          </p>
          <RoleCards />
        </section>

        <footer className="mx-auto w-full max-w-5xl px-6 pb-10 text-xs text-light-text/50">
          SkyOps Air is a fictional airline for a portfolio project. Its schedule is modelled on
          real routes from Lagos; it is not affiliated with any airline.
        </footer>
      </main>
    </DemoEntry>
  );
}

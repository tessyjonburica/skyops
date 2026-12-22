import Link from 'next/link';
import {
  ArrowRight,
  DoorOpen,
  TicketCheck,
  TriangleAlert,
  UserRoundCheck,
  Users,
} from 'lucide-react';
import { NetworkRings } from '@/components/brand/network-rings';
import { DemoEntry, RoleCards, StartTourButton } from '@/components/landing/demo-entry';
import { PassengerFooter, PassengerHeader } from '@/components/passenger-shell';

const CHECKS = [
  {
    icon: UserRoundCheck,
    title: 'Crew',
    body: 'Who runs out of legal duty time, and which standby can take over.',
  },
  {
    icon: Users,
    title: 'Passengers',
    body: 'Who needs a new seat first: children alone, wheelchair users, tight connections.',
  },
  {
    icon: DoorOpen,
    title: 'Gates',
    body: 'Which stands clash once the rest of the day moves.',
  },
];

export default function Home() {
  return (
    <DemoEntry>
      <main className="flex flex-1 flex-col">
        <section className="on-dark relative bg-brand-indigo text-white">
          <div className="absolute inset-0 overflow-hidden">
            <NetworkRings className="absolute top-[31rem] left-1/2 w-[30rem] -translate-x-[60%] sm:top-[22rem] sm:w-[46rem] sm:-translate-x-1/2 lg:top-1/2 lg:left-auto lg:-right-10 lg:w-[38rem] lg:translate-x-0 lg:-translate-y-1/2 xl:-right-2 xl:w-[48rem]" />
          </div>
          <PassengerHeader />
          <div className="relative mx-auto max-w-6xl px-4 pt-10 pb-[32rem] sm:px-6 sm:pb-[36rem] lg:pt-24 lg:pb-36">
            <div className="lg:max-w-[27rem]">
              <h1 className="display text-5xl sm:text-6xl">Run an airline for a day</h1>
              <p className="mt-5 text-lg leading-relaxed text-white/90">
                SkyOps Air flies from Lagos to six cities. Book a seat, roster the crew, watch the
                network. Then cancel a flight, and approve the plan that gets everyone moving again.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <StartTourButton />
                <Link href="/search" className="btn btn-quiet bg-brand-indigo text-base">
                  Book a flight
                </Link>
              </div>
              <p className="mt-4 text-sm text-white/80">The tour takes about three minutes.</p>
            </div>
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
          <h2 className="display text-3xl">Pick a role</h2>
          <p className="mt-2 text-light-text/80">
            One click signs you in with that role&apos;s demo account. Nothing to register.
          </p>
          <RoleCards />
        </section>

        <section className="bg-white">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
            <h2 className="display max-w-2xl text-3xl">
              One cancelled flight, one plan to approve
            </h2>
            <p className="mt-3 max-w-2xl text-light-text/80">
              A cancellation breaks the crew, the passengers and the gates at once. SkyOps checks
              all three in parallel, then a controller reviews a single plan and can roll it back.
            </p>
            <div className="mt-10 grid items-center gap-4 lg:grid-cols-[13rem_auto_1fr_auto_13rem]">
              <Outcome icon={TriangleAlert} tone="text-status-cancelled" title="Flight cancelled">
                A controller cancels it, or the bad day does.
              </Outcome>
              <Arrow />
              <ul className="divide-y divide-brand-navy/10 rounded-2xl bg-light-bg px-5">
                {CHECKS.map(({ icon: Icon, title, body }) => (
                  <li key={title} className="flex gap-3 py-4">
                    <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-brand-sky" />
                    <p>
                      <span className="font-semibold">{title}.</span>{' '}
                      <span className="text-light-text/80">{body}</span>
                    </p>
                  </li>
                ))}
              </ul>
              <Arrow />
              <Outcome icon={TicketCheck} tone="text-status-ontime" title="Everyone rebooked">
                Passengers keep the new flight, pick another, or take a refund.
              </Outcome>
            </div>
          </div>
        </section>

        <PassengerFooter>
          SkyOps Air is a fictional airline built as a portfolio project. Its schedule is modelled
          on real routes from Lagos; it is not affiliated with any airline.
        </PassengerFooter>
      </main>
    </DemoEntry>
  );
}

function Outcome({
  icon: Icon,
  tone,
  title,
  children,
}: {
  icon: typeof TriangleAlert;
  tone: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <Icon aria-hidden className={`size-7 ${tone}`} />
      <p className="mt-2 text-lg font-semibold">{title}</p>
      <p className="mt-1 text-sm text-light-text/80">{children}</p>
    </div>
  );
}

function Arrow() {
  return <ArrowRight aria-hidden className="size-6 rotate-90 text-brand-sky lg:rotate-0" />;
}

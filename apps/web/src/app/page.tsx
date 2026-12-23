import Link from 'next/link';
import { DoorOpen, UserRoundCheck, Users, type LucideIcon } from 'lucide-react';
import { NetworkRings } from '@/components/brand/network-rings';
import { DemoEntry, RoleCards, StartTourButton } from '@/components/landing/demo-entry';
import { PassengerFooter, PassengerHeader } from '@/components/passenger-shell';
import type { RoleTone } from '@/lib/demo-roles';

/** What SkyOps looks at when a flight is cancelled, in the colour of whoever it is about. */
const CHECKS: Array<{ tone: RoleTone; icon: LucideIcon; title: string; body: string }> = [
  {
    tone: 'crew',
    icon: UserRoundCheck,
    title: 'Crew',
    body: 'Pilots may only work so many hours. SkyOps finds who has run out, and who can take over.',
  },
  {
    tone: 'passenger',
    icon: Users,
    title: 'Passengers',
    body: 'Everyone needs a new seat. Children alone, wheelchair users and tight connections go first.',
  },
  {
    tone: 'ops',
    icon: DoorOpen,
    title: 'Gates',
    body: 'Later flights need somewhere to park. SkyOps moves any two that want the same gate.',
  },
];

const WORDS = [
  {
    term: 'Operations control',
    meaning: 'The room that runs the airline’s day and decides what to do when it goes wrong.',
  },
  {
    term: 'Crew roster',
    meaning: 'The timetable of who flies, who is on call and who is resting.',
  },
  {
    term: 'Legal duty',
    meaning: 'A shift that respects the limits on working hours and rest between flights.',
  },
  {
    term: 'Turnaround',
    meaning: 'Cleaning, fuelling and boarding an aircraft between two flights.',
  },
  {
    term: 'Disruption',
    meaning: 'A cancellation or long delay that upsets the rest of the day.',
  },
  {
    term: 'Recovery plan',
    meaning: 'The set of changes that gets crew, passengers and aircraft moving again.',
  },
];

export default function Home() {
  return (
    <DemoEntry>
      <main className="flex flex-1 flex-col">
        <section className="on-dark relative bg-brand-indigo text-white">
          <div className="absolute inset-0 overflow-hidden">
            <NetworkRings className="absolute -bottom-10 left-1/2 w-[30rem] -translate-x-[60%] sm:-bottom-24 sm:w-[46rem] sm:-translate-x-1/2 lg:top-1/2 lg:bottom-auto lg:left-auto lg:-right-10 lg:w-[38rem] lg:translate-x-0 lg:-translate-y-1/2 xl:-right-2 xl:w-[48rem]" />
          </div>
          <PassengerHeader />
          <div className="relative mx-auto max-w-6xl px-4 pt-10 pb-[28rem] sm:px-6 sm:pb-[36rem] lg:pt-24 lg:pb-36">
            <div className="lg:max-w-[27rem]">
              <h1 className="display text-5xl sm:text-6xl">Run an airline for a day</h1>
              <p className="mt-5 text-lg leading-relaxed text-white/90">
                SkyOps is the software behind a small airline, and you can try all of it. Book a
                seat as a passenger. Then switch sides, cancel that flight, and see how the airline
                gets everyone moving again.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <StartTourButton />
                <Link href="/search" className="btn btn-quiet bg-brand-indigo py-3 text-base">
                  Book a flight
                </Link>
              </div>
              <p className="mt-4 text-sm text-white/80">
                Three minutes, no sign-up. The airline is made up and no real money is taken.
              </p>
            </div>
          </div>
        </section>
        <ClothStripe />

        <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
          <h2 className="display text-3xl sm:text-4xl">Who do you want to be?</h2>
          <p className="mt-3 max-w-2xl text-lg text-light-text/80">
            Five people keep this airline going. Pick one and you are signed in as them. You can
            switch at any time from the menu at the top right.
          </p>
          <RoleCards />
        </section>

        <section id="how-it-works" className="scroll-mt-4 bg-white">
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
            <h2 className="display max-w-2xl text-3xl sm:text-4xl">
              What happens when a flight is cancelled?
            </h2>
            <p className="mt-3 max-w-2xl text-lg text-light-text/80">
              One cancellation leaves people without seats, crew in the wrong city and aircraft in
              the way. This is what SkyOps does about it.
            </p>
            <ol className="mt-10 space-y-10">
              <Step n={1} title="A flight is cancelled">
                Perhaps the aircraft has a fault. You can cause it yourself as the ops controller.
              </Step>
              <Step n={2} title="SkyOps checks three things at once">
                It takes less than a second.
                <ul className="mt-5 grid gap-4 md:grid-cols-3">
                  {CHECKS.map(({ tone, icon: Icon, title, body }) => (
                    <li
                      key={title}
                      data-tone={tone}
                      className="rounded-2xl bg-role p-5 text-role-ink"
                    >
                      <Icon aria-hidden className="size-6" />
                      <p className="mt-3 text-lg font-semibold">{title}</p>
                      <p className="mt-1 text-sm leading-relaxed">{body}</p>
                    </li>
                  ))}
                </ul>
              </Step>
              <Step n={3} title="You approve one plan">
                The controller sees every change with the reason for it, and applies them all in one
                step. If it was a mistake, they can undo it.
              </Step>
              <Step n={4} title="Everyone gets moving again">
                Passengers find a new flight already booked. They can keep it, pick another, or take
                a refund.
              </Step>
            </ol>
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6">
          <h2 className="display text-3xl sm:text-4xl">Airline words, in plain English</h2>
          <p className="mt-3 max-w-2xl text-lg text-light-text/80">
            Each staff page also has its own guide at the top.
          </p>
          <dl className="mt-8 grid gap-x-10 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
            {WORDS.map((w) => (
              <div key={w.term} className="border-t-2 border-brand-navy pt-3">
                <dt className="text-lg font-semibold">{w.term}</dt>
                <dd className="mt-1 text-light-text/80">{w.meaning}</dd>
              </div>
            ))}
          </dl>
        </section>

        <PassengerFooter>
          SkyOps Air is a fictional airline built as a portfolio project. Its schedule is modelled
          on real routes from Lagos; it is not affiliated with any airline.
        </PassengerFooter>
      </main>
    </DemoEntry>
  );
}

/** A woven edge in the five role colours, the same ones the cards below use. Decoration only. */
function ClothStripe() {
  const tones: RoleTone[] = ['passenger', 'ops', 'crew', 'agent', 'admin'];
  return (
    <div aria-hidden className="flex h-3">
      {tones.map((tone) => (
        <span key={tone} data-tone={tone} className="flex-1 bg-role" />
      ))}
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 sm:gap-x-6">
      <span
        aria-hidden
        className="figure grid size-10 place-items-center rounded-full bg-brand-indigo text-lg text-white sm:size-12 sm:text-xl"
      >
        {n}
      </span>
      <div className="pt-1.5 sm:pt-2">
        <h3 className="text-xl font-semibold">{title}</h3>
        <div className="mt-1 text-light-text/80">{children}</div>
      </div>
    </li>
  );
}

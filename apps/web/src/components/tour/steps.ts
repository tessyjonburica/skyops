import { addDays, localDate, type Role } from '@skyops/domain';
import { API_URL } from '@/lib/api';
import type { ClockState, PaxLine, RecoveryPlan } from '@/lib/api/types';
import { rememberBooking } from '@/lib/booking-access';
import { crewGet } from '@/lib/crew-api';
import { searchHref } from '@/lib/search-params';
import type { TourState } from '@/lib/tour';

/** What to say, and what to point at, on one of a step's pages. */
export interface TourHint {
  page: RegExp;
  text: string;
  /** `data-tour` name of the element to ring. */
  target?: string;
  /** The visitor still has something to do on this page, so the tour's own button stays quiet. */
  todo?: boolean;
  /** Which corner keeps the card off the target. Left unless said. */
  side?: 'right';
}

export interface TourStep {
  title: string;
  role: Role;
  /** Where the step starts. Runs signed in as `role`. */
  href: string | ((tour: TourState) => string | Promise<string>);
  hints: TourHint[];
  /** Label of the button that moves on; none when the page itself moves the tour on. */
  next?: string;
}

/** The demo script, as five steps. The visitor does the clicking; the tour points and explains. */
export const TOUR_STEPS: TourStep[] = [
  {
    title: 'Book a flight',
    role: 'PASSENGER',
    href: async () => {
      const res = await fetch(`${API_URL}/api/v1/clock`, { cache: 'no-store' });
      const { now } = (await res.json()) as ClockState;
      const date = addDays(localDate(new Date(now), 'Africa/Lagos'), 1);
      return searchHref({ from: 'LOS', to: 'ABV', date, pax: 1 });
    },
    hints: [
      {
        page: /^\/search/,
        text: 'Tomorrow’s flights from Lagos to Abuja. Each price is the cheapest fare still open. Select one to see its seats.',
        target: 'select-flight',
        todo: true,
      },
      {
        page: /^\/seats/,
        text: 'Pick a seat and hold it. A hold locks the seat for 10 minutes, so two people can never buy the same one.',
        target: 'hold-seat',
        todo: true,
        side: 'right',
      },
      {
        page: /^\/checkout/,
        text: 'Type any name, then book. You get a real-looking booking reference.',
        target: 'book',
        todo: true,
      },
      {
        page: /^\/booking/,
        text: 'Fill in the test card and pay to get e-tickets. Then move on: something is about to go wrong.',
        target: 'pay',
        todo: true,
        side: 'right',
      },
    ],
    next: 'Go to the control centre',
  },
  {
    title: 'Watch the network',
    role: 'OPS_CONTROLLER',
    href: '/ops',
    hints: [
      {
        page: /^\/ops$/,
        text: 'You are now the ops controller. The map and board show today’s flights; select a flight to see its turnaround, gate and crew legality.',
        target: 'flight-board',
      },
      {
        page: /^\/ops\/(gates|turnarounds)/,
        text: 'Gates and turnarounds are planned per airport and per aircraft, with conflicts flagged.',
      },
    ],
    next: 'Break something',
  },
  {
    title: 'Run the bad day',
    role: 'OPS_CONTROLLER',
    href: '/ops/recovery',
    hints: [
      {
        page: /^\/ops\/recovery$/,
        text: 'This cancels one flight and delays another for hours, with real knock-on effects. Press “Run the bad day”.',
        target: 'bad-day',
      },
    ],
  },
  {
    title: 'Approve the recovery',
    role: 'OPS_CONTROLLER',
    href: (tour) => (tour.planId ? `/ops/recovery/${tour.planId}` : '/ops/recovery'),
    hints: [
      {
        page: /^\/ops\/recovery\/.+/,
        text: 'SkyOps checked crew, passengers and gates in parallel and built one plan. Read why a crew member is illegal and who gets rebooked first, then approve it.',
        target: 'approve-plan',
        todo: true,
      },
    ],
    next: 'See it as the passenger',
  },
  {
    title: 'Back as the passenger',
    role: 'PASSENGER',
    href: (tour) => (tour.locator ? `/booking/${tour.locator}` : '/manage'),
    hints: [
      {
        page: /^\/booking/,
        text: 'You are now a passenger from the cancelled flight. The new flight is already booked, and you can keep it, pick another, or take a refund or voucher.',
        target: 'offer',
        side: 'right',
      },
    ],
  },
];

/**
 * After step 4: the booking to show in the last step. The bad day always puts the demo passenger,
 * Ada, on the cancelled flight; if a controller left that line out, any rebooked passenger will do.
 * Throws a sentence for the visitor when the plan has not been applied yet.
 */
export async function disruptedBooking(planId: string | null): Promise<string> {
  if (!planId) throw new Error('Run the bad day first, so there is a plan to approve.');
  const plan = await crewGet<RecoveryPlan>(`/api/v1/recovery-plans/${planId}`);
  if (plan.status !== 'APPLIED') throw new Error('Press “Approve and apply” first, then carry on.');
  const passengers = plan.lines.filter((l): l is PaxLine => l.kind === 'PAX');
  const line =
    passengers.find((l) => l.passengers.some((p) => p.name === 'Ada Passenger')) ?? passengers[0];
  const name = line?.passengers[0]?.name;
  if (!line || !name) throw new Error('This plan moved no passengers. Run the bad day again.');
  rememberBooking(line.locator, name.slice(name.indexOf(' ') + 1));
  return line.locator;
}

import { PlaneTakeoff, Radar, ShieldCheck, Ticket, Users, type LucideIcon } from 'lucide-react';
import { DEMO_ACCOUNTS } from '@skyops/domain';
import type { Session } from './session';

export type Role = Session['user']['role'];

/** A role's colours: put it in `data-tone` and use `bg-role`, `text-role-ink` (tokens.css). */
export type RoleTone = 'passenger' | 'ops' | 'crew' | 'agent' | 'admin';

export interface DemoRole {
  role: Role;
  /** `/demo/<slug>` opens the demo signed in as this role. */
  slug: RoleTone;
  label: string;
  /** What the role does, on the landing page cards. */
  body: string;
  /** Things to try, on the landing page cards. */
  tries: readonly string[];
  /** The same in a few words, for the role menu. */
  short: string;
  icon: LucideIcon;
  /** Where the role lands. */
  home: string;
  /** The pages that are this role's own desk; switching back to the role returns to the last one. */
  desk: RegExp;
}

/** The demo's roles, in the order visitors meet them. */
export const DEMO_ROLES: readonly DemoRole[] = [
  {
    role: 'PASSENGER',
    slug: 'passenger',
    label: 'Passenger',
    body: 'You want to fly somewhere. Book a trip and see what happens when it goes wrong.',
    tries: ['Choose a flight and a seat', 'Pay with a test card', 'Get your boarding pass'],
    short: 'Book, check in, get rebooked',
    icon: PlaneTakeoff,
    home: '/search',
    desk: /^\/(search|seats|checkout|booking|manage)(\/|$)/,
  },
  {
    role: 'OPS_CONTROLLER',
    slug: 'ops',
    label: 'Ops controller',
    body: 'You run the airline today. Watch every flight, and fix the day when one is cancelled.',
    tries: [
      'Follow flights on a live map',
      'Cancel or delay a flight',
      'Approve the plan that fixes it',
    ],
    short: 'Run the day, approve recovery plans',
    icon: Radar,
    home: '/ops',
    desk: /^\/ops(\/|$)/,
  },
  {
    role: 'CREW_SCHEDULER',
    slug: 'crew',
    label: 'Crew scheduler',
    body: 'You decide who flies. Pilots must rest, and SkyOps checks every rule for you.',
    tries: ['See the week’s rosters', 'Find out why a duty is not allowed', 'Fill an empty seat'],
    short: 'Build legal rosters',
    icon: Users,
    home: '/crew',
    desk: /^\/crew(\/|$)/,
  },
  {
    role: 'AGENT',
    slug: 'agent',
    label: 'Reservations agent',
    body: 'You are the help desk. Find a customer’s booking and sort it out.',
    tries: ['Look up a booking', 'Move it to another flight', 'Cancel it or check it in'],
    short: 'Change, cancel or check in a booking',
    icon: Ticket,
    home: '/agent',
    desk: /^\/(agent|booking)(\/|$)/,
  },
  {
    role: 'ADMIN',
    slug: 'admin',
    label: 'Admin',
    body: 'You look after the demo itself, for everyone who is using it.',
    tries: ['Speed up the clock', 'Jump to another time', 'Reset everything'],
    short: 'Set the clock, reset the demo',
    icon: ShieldCheck,
    home: '/admin',
    desk: /^\/admin(\/|$)/,
  },
];

export function demoRole(role: Role): DemoRole {
  const found = DEMO_ROLES.find((r) => r.role === role);
  if (!found) throw new Error(`No demo role ${role}`);
  return found;
}

export function demoRoleByTone(tone: RoleTone): DemoRole {
  const found = DEMO_ROLES.find((r) => r.slug === tone);
  if (!found) throw new Error(`No demo role ${tone}`);
  return found;
}

/** Who a visitor becomes, for example "Ada Passenger". */
export const demoName = (role: Role): string =>
  DEMO_ACCOUNTS.find((a) => a.role === role)?.displayName ?? '';

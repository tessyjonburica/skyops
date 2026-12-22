import { PlaneTakeoff, Radar, ShieldCheck, Ticket, Users, type LucideIcon } from 'lucide-react';
import { DEMO_ACCOUNTS } from '@skyops/domain';
import type { Session } from './session';

export type Role = Session['user']['role'];

export interface DemoRole {
  role: Role;
  /** `/demo/<slug>` opens the demo signed in as this role. */
  slug: string;
  label: string;
  /** What the role does, on the landing page cards. */
  body: string;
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
    body: 'Search flights, pick a seat, book, check in and get rebooked when things go wrong.',
    short: 'Book, check in, get rebooked',
    icon: PlaneTakeoff,
    home: '/search',
    desk: /^\/(search|seats|checkout|booking|manage)(\/|$)/,
  },
  {
    role: 'OPS_CONTROLLER',
    slug: 'ops',
    label: 'Ops controller',
    body: 'Watch the network live, manage gates and turnarounds, approve recovery plans.',
    short: 'Run the day, approve recovery plans',
    icon: Radar,
    home: '/ops',
    desk: /^\/ops(\/|$)/,
  },
  {
    role: 'CREW_SCHEDULER',
    slug: 'crew',
    label: 'Crew scheduler',
    body: 'Build rosters and see exactly why a pilot is legal, close to a limit, or illegal.',
    short: 'Build legal rosters',
    icon: Users,
    home: '/crew',
    desk: /^\/crew(\/|$)/,
  },
  {
    role: 'AGENT',
    slug: 'agent',
    label: 'Reservations agent',
    body: 'Find a booking by reference and last name, then change it, cancel it or check it in.',
    short: 'Change, cancel or check in a booking',
    icon: Ticket,
    home: '/agent',
    desk: /^\/(agent|booking)(\/|$)/,
  },
  {
    role: 'ADMIN',
    slug: 'admin',
    label: 'Admin',
    body: 'Run the business clock and put the shared demo back to its starting point.',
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

/** Who a visitor becomes, for example "Ada Passenger". */
export const demoName = (role: Role): string =>
  DEMO_ACCOUNTS.find((a) => a.role === role)?.displayName ?? '';

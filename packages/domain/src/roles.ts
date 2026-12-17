import { z } from 'zod';

/** Who is using SkyOps. Enforced by JWT claims on the API and route groups on the web. */
export const Role = z.enum(['PASSENGER', 'AGENT', 'CREW_SCHEDULER', 'OPS_CONTROLLER', 'ADMIN']);
export type Role = z.infer<typeof Role>;

/** Cockpit and cabin ranks. Pilots follow the flight-crew rule set, cabin crew their own. */
export const CrewRank = z.enum(['CAPTAIN', 'FIRST_OFFICER', 'PURSER', 'CABIN_CREW']);
export type CrewRank = z.infer<typeof CrewRank>;

export const isFlightCrew = (rank: CrewRank): boolean =>
  rank === 'CAPTAIN' || rank === 'FIRST_OFFICER';

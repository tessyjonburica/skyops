/**
 * The aircraft type a route is planned with until a tail is assigned (Phase 1 simplification,
 * labelled as such): domestic legs fly the 737-500, short international legs the 737-800 and
 * long-haul (over four hours) the 777.
 */
export interface GaugeInput {
  originCountry: string;
  destinationCountry: string;
  blockMinutes: number;
}

export function plannedAircraftType(route: GaugeInput): string {
  if (route.originCountry === route.destinationCountry) return 'B735';
  return route.blockMinutes > 240 ? 'B772' : 'B738';
}

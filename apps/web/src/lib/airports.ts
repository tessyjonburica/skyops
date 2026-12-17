/**
 * The SkyOps Air network, for the search form. Mirrors the API seed
 * (apps/api/prisma/seed.ts); move to an /airports endpoint when admin can edit the network.
 */
export const AIRPORTS = [
  { iata: 'LOS', timeZone: 'Africa/Lagos', city: 'Lagos', name: 'Murtala Muhammed International' },
  { iata: 'ABV', timeZone: 'Africa/Lagos', city: 'Abuja', name: 'Nnamdi Azikiwe International' },
  {
    iata: 'PHC',
    timeZone: 'Africa/Lagos',
    city: 'Port Harcourt',
    name: 'Port Harcourt International',
  },
  { iata: 'KAN', timeZone: 'Africa/Lagos', city: 'Kano', name: 'Mallam Aminu Kano International' },
  { iata: 'ENU', timeZone: 'Africa/Lagos', city: 'Enugu', name: 'Akanu Ibiam International' },
  { iata: 'ACC', timeZone: 'Africa/Accra', city: 'Accra', name: 'Kotoka International' },
  { iata: 'DXB', timeZone: 'Asia/Dubai', city: 'Dubai', name: 'Dubai International' },
] as const;

export function cityOf(iata: string): string {
  return AIRPORTS.find((a) => a.iata === iata)?.city ?? iata;
}

/** IANA time zone of a network airport (the hub's when unknown). */
export function timeZoneOf(iata: string): string {
  return AIRPORTS.find((a) => a.iata === iata)?.timeZone ?? 'Africa/Lagos';
}

/**
 * The SkyOps Air network, for the search form. Mirrors the API seed
 * (apps/api/prisma/seed.ts); move to an /airports endpoint when admin can edit the network.
 */
export const AIRPORTS = [
  {
    iata: 'LOS',
    lat: 6.5774,
    lon: 3.3212,
    timeZone: 'Africa/Lagos',
    city: 'Lagos',
    name: 'Murtala Muhammed International',
  },
  {
    iata: 'ABV',
    lat: 9.0068,
    lon: 7.2632,
    timeZone: 'Africa/Lagos',
    city: 'Abuja',
    name: 'Nnamdi Azikiwe International',
  },
  {
    iata: 'PHC',
    lat: 5.0155,
    lon: 6.9496,
    timeZone: 'Africa/Lagos',
    city: 'Port Harcourt',
    name: 'Port Harcourt International',
  },
  {
    iata: 'KAN',
    lat: 12.0476,
    lon: 8.5246,
    timeZone: 'Africa/Lagos',
    city: 'Kano',
    name: 'Mallam Aminu Kano International',
  },
  {
    iata: 'ENU',
    lat: 6.4743,
    lon: 7.562,
    timeZone: 'Africa/Lagos',
    city: 'Enugu',
    name: 'Akanu Ibiam International',
  },
  {
    iata: 'ACC',
    lat: 5.6052,
    lon: -0.1668,
    timeZone: 'Africa/Accra',
    city: 'Accra',
    name: 'Kotoka International',
  },
  {
    iata: 'DXB',
    lat: 25.2528,
    lon: 55.3644,
    timeZone: 'Asia/Dubai',
    city: 'Dubai',
    name: 'Dubai International',
  },
] as const;

export function cityOf(iata: string): string {
  return AIRPORTS.find((a) => a.iata === iata)?.city ?? iata;
}

/** IANA time zone of a network airport (the hub's when unknown). */
export function timeZoneOf(iata: string): string {
  return AIRPORTS.find((a) => a.iata === iata)?.timeZone ?? 'Africa/Lagos';
}

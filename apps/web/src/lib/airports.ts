/**
 * The SkyOps Air network, for the search form. Mirrors the API seed
 * (apps/api/prisma/seed.ts); move to an /airports endpoint when admin can edit the network.
 */
export const AIRPORTS = [
  { iata: 'LOS', city: 'Lagos', name: 'Murtala Muhammed International' },
  { iata: 'ABV', city: 'Abuja', name: 'Nnamdi Azikiwe International' },
  { iata: 'PHC', city: 'Port Harcourt', name: 'Port Harcourt International' },
  { iata: 'KAN', city: 'Kano', name: 'Mallam Aminu Kano International' },
  { iata: 'ENU', city: 'Enugu', name: 'Akanu Ibiam International' },
  { iata: 'ACC', city: 'Accra', name: 'Kotoka International' },
  { iata: 'DXB', city: 'Dubai', name: 'Dubai International' },
] as const;

export function cityOf(iata: string): string {
  return AIRPORTS.find((a) => a.iata === iata)?.city ?? iata;
}

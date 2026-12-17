// Types generated from the API's OpenAPI document. Regenerate after an API contract change:
//   pnpm --filter api build && pnpm --filter api openapi:export && pnpm --filter web api:types
import type { components } from './schema';

type Schemas = components['schemas'];
export type FlightSearchResult = Schemas['FlightSearchResultDto'];
export type Journey = Schemas['JourneyDto'];
export type Itinerary = Schemas['ItineraryDto'];
export type ItinerarySegment = Schemas['ItinerarySegmentDto'];
export type DateStripDay = Schemas['DateStripDayDto'];

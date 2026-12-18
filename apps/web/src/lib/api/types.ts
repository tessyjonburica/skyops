// Types generated from the API's OpenAPI document. Regenerate after an API contract change:
//   pnpm --filter api build && pnpm --filter api openapi:export && pnpm --filter web api:types
import type { components } from './schema';

type Schemas = components['schemas'];
export type FlightSearchResult = Schemas['FlightSearchResultDto'];
export type Journey = Schemas['JourneyDto'];
export type Itinerary = Schemas['ItineraryDto'];
export type ItinerarySegment = Schemas['ItinerarySegmentDto'];
export type DateStripDay = Schemas['DateStripDayDto'];
export type SeatMap = Schemas['SeatMapDto'];
export type SeatMapRow = Schemas['SeatMapRowDto'];
export type SeatMapSeat = Schemas['SeatMapSeatDto'];
export type SeatHold = Schemas['SeatHoldDto'];
export type SeatConflict = Schemas['SeatConflictDto'];
export type BookingQuote = Schemas['BookingQuoteDto'];
export type QuoteLeg = Schemas['QuoteLegDto'];
export type BookingView = Schemas['BookingViewDto'];
export type BookingSegment = Schemas['BookingSegmentDto'];
export type BookingPassenger = Schemas['BookingPassengerDto'];
export type SegmentCheckIn = Schemas['SegmentCheckInDto'];
export type BoardingPass = Schemas['BoardingPassDto'];
export type CheckInResult = Schemas['CheckInResultDto'];
export type BookingHistoryEntry = Schemas['BookingHistoryEntryDto'];
export type RefundQuote = Schemas['RefundQuoteDto'];
export type ChangeQuote = Schemas['ChangeQuoteDto'];
export type ChangeOption = Schemas['ChangeOptionDto'];
export type ClockState = Schemas['ClockStateDto'];
export type LegalityFinding = Schemas['LegalityFindingDto'];
export type CrewMember = Schemas['CrewMemberDto'];
export type DutyLeg = Schemas['DutyLegDto'];
export type RosterDuty = Schemas['RosterDutyDto'];
export type CrewRoster = Schemas['CrewRosterDto'];
export type RosterGrid = Schemas['RosterGridDto'];
export type Pairing = Schemas['PairingDto'];
export type AssignmentResult = Schemas['AssignmentResultDto'];
export type RosterCheckResult = Schemas['RosterCheckResultDto'];
export type Swap = Schemas['SwapDto'];
export type Verdict = 'LEGAL' | 'WARNING' | 'ILLEGAL';

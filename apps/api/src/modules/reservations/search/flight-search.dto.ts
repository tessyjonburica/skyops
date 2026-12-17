import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/*
 * Swagger shapes for GET /flights/search. The source of truth is the Zod schema in
 * @skyops/domain (flight-search.ts); these classes only document it and must mirror it.
 */

const FARE_CLASSES = ['Y', 'M', 'K', 'Q'];
const LEG_STATUSES = [
  'SCHEDULED',
  'DELAYED',
  'BOARDING',
  'DEPARTED',
  'AIRBORNE',
  'DIVERTED',
  'LANDED',
  'ARRIVED',
  'CANCELLED',
];

export class ItinerarySegmentDto {
  @ApiProperty({ format: 'uuid' }) legId!: string;
  @ApiProperty({ example: 'SKO100' }) flightNo!: string;
  @ApiProperty({ example: 'LOS' }) origin!: string;
  @ApiProperty({ example: 'ABV' }) destination!: string;
  @ApiProperty({ format: 'date-time', example: '2027-01-15T06:00:00.000Z' })
  departureUtc!: string;
  @ApiProperty({ format: 'date-time', example: '2027-01-15T07:15:00.000Z' })
  arrivalUtc!: string;
  @ApiProperty({ example: '07:00', description: 'Local time at the origin' })
  departureLocal!: string;
  @ApiProperty({
    example: '08:15',
    description: 'Local time at the destination',
  })
  arrivalLocal!: string;
  @ApiProperty({ format: 'date', example: '2027-01-15' })
  departureDate!: string;
  @ApiProperty({ format: 'date', example: '2027-01-15' }) arrivalDate!: string;
  @ApiProperty({ example: 75 }) durationMinutes!: number;
  @ApiProperty({ enum: LEG_STATUSES, enumName: 'LegStatus' }) status!: string;
  @ApiProperty({
    enum: FARE_CLASSES,
    enumName: 'FareClass',
    nullable: true,
    type: String,
  })
  fareClass!: string | null;
}

export class ItineraryFareDto {
  @ApiProperty({ example: 'NGN' }) currency!: string;
  @ApiProperty({
    example: 8_000_000,
    description: 'One passenger, all segments, minor units (kobo)',
  })
  perPassengerMinor!: number;
  @ApiProperty({ example: 16_000_000, description: 'Whole party, minor units' })
  totalMinor!: number;
  @ApiProperty() refundable!: boolean;
  @ApiProperty({ example: 4_000_000 }) changeFeeMinor!: number;
  @ApiProperty({ example: 15 }) baggageKg!: number;
}

export class ItineraryDto {
  @ApiProperty({ description: 'Leg ids joined with +' }) id!: string;
  @ApiProperty({ type: [ItinerarySegmentDto] })
  segments!: ItinerarySegmentDto[];
  @ApiProperty({ example: 0 }) stops!: number;
  @ApiProperty({ example: 75 }) durationMinutes!: number;
  @ApiProperty({
    example: 0,
    description: '1 means the trip arrives the next day (+1)',
  })
  arrivalDayOffset!: number;
  @ApiProperty({ type: ItineraryFareDto, nullable: true })
  fare!: ItineraryFareDto | null;
  @ApiProperty({ example: 4 }) seatsLeft!: number;
  @ApiProperty() soldOut!: boolean;
}

export class DateStripDayDto {
  @ApiProperty({ format: 'date' }) date!: string;
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Cheapest fare per passenger, minor units',
  })
  cheapestMinor!: number | null;
}

export class JourneyDto {
  @ApiProperty({ example: 'LOS' }) origin!: string;
  @ApiProperty({ example: 'ABV' }) destination!: string;
  @ApiProperty({ format: 'date' }) date!: string;
  @ApiProperty({ type: [ItineraryDto] }) itineraries!: ItineraryDto[];
  @ApiProperty({
    type: [DateStripDayDto],
    description: 'Three days either side',
  })
  dateStrip!: DateStripDayDto[];
}

export class FlightSearchResultDto {
  @ApiProperty({ example: 2 }) pax!: number;
  @ApiProperty({ example: 'NGN' }) currency!: string;
  @ApiProperty({ type: JourneyDto }) outbound!: JourneyDto;
  @ApiPropertyOptional({ type: JourneyDto, nullable: true })
  inbound!: JourneyDto | null;
}

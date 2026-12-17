import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PartyDto } from '../seats/seat-map.dto.js';

/*
 * Swagger shapes for bookings. The Zod schemas in @skyops/domain (booking.ts) are the source of
 * truth; these classes only document them and must mirror them.
 */

const FARE_CLASSES = ['Y', 'M', 'K', 'Q'];
const PAX_TYPES = ['ADT', 'CHD', 'INF'];
const BOOKING_STATUSES = [
  'HELD',
  'CONFIRMED',
  'TICKETED',
  'CHECKED_IN',
  'DISRUPTED',
  'CANCELLED',
  'REFUNDED',
  'EXPIRED',
];
const SEGMENT_STATUSES = [
  'CONFIRMED',
  'CHECKED_IN',
  'BOARDED',
  'FLOWN',
  'DISRUPTED',
  'CANCELLED',
];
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

export class BookingQuoteRequestDto {
  @ApiProperty({ type: String, isArray: true, format: 'uuid' })
  legIds!: string[];
  @ApiProperty({ type: PartyDto }) party!: PartyDto;
}

export class FareRulesDto {
  @ApiProperty({ enum: FARE_CLASSES, enumName: 'FareClass' })
  fareClass!: string;
  @ApiProperty() refundable!: boolean;
  @ApiProperty({ example: 2_500_000 }) changeFeeMinor!: number;
  @ApiProperty({ example: 23 }) baggageKg!: number;
}

export class QuoteLegDto {
  @ApiProperty({ format: 'uuid' }) legId!: string;
  @ApiProperty({ example: 'SKO100' }) flightNo!: string;
  @ApiProperty({ example: 'LOS' }) origin!: string;
  @ApiProperty({ example: 'ABV' }) destination!: string;
  @ApiProperty({ format: 'date-time' }) departureUtc!: string;
  @ApiProperty({ type: FareRulesDto }) rules!: FareRulesDto;
  @ApiProperty({ example: 10_000_000 }) adultFareMinor!: number;
  @ApiProperty({ example: 1_000_000 }) infantFareMinor!: number;
}

export class BookingQuoteDto {
  @ApiProperty({ type: QuoteLegDto, isArray: true }) legs!: QuoteLegDto[];
  @ApiProperty({ type: PartyDto }) party!: PartyDto;
  @ApiProperty({ example: 20_000_000 }) totalMinor!: number;
  @ApiProperty({ example: 'NGN' }) currency!: string;
}

export class PassengerInputDto {
  @ApiProperty({ enum: PAX_TYPES, enumName: 'PassengerType' }) type!: string;
  @ApiProperty({ example: 'Ada' }) firstName!: string;
  @ApiProperty({ example: 'Obi' }) lastName!: string;
  @ApiPropertyOptional({
    description: 'Infants: index of the adult whose lap they sit on',
  })
  infantOf?: number;
}

export class ContactDto {
  @ApiProperty({ example: 'ada@example.com' }) email!: string;
}

export class CreateBookingRequestDto {
  @ApiProperty({ type: String, isArray: true, format: 'uuid' })
  legIds!: string[];
  @ApiProperty({
    format: 'uuid',
    description: 'Seat hold covering every seated passenger',
  })
  holdId!: string;
  @ApiProperty({ type: ContactDto }) contact!: ContactDto;
  @ApiProperty({ type: PassengerInputDto, isArray: true })
  passengers!: PassengerInputDto[];
  @ApiPropertyOptional({
    description: 'Total shown to the passenger; a higher fare gives 409',
  })
  quotedTotalMinor?: number;
}

export class BookingPassengerDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: PAX_TYPES, enumName: 'PassengerType' }) type!: string;
  @ApiProperty() firstName!: string;
  @ApiProperty() lastName!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) infantOfId!:
    string | null;
}

export class SegmentCheckInDto {
  @ApiProperty({ format: 'date-time' }) opensUtc!: string;
  @ApiProperty({ format: 'date-time' }) closesUtc!: string;
  @ApiProperty({
    enum: ['NOT_OPEN', 'OPEN', 'CLOSED'],
    enumName: 'CheckInState',
  })
  state!: string;
}

export class BookingSegmentDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) passengerId!: string;
  @ApiProperty({ format: 'uuid' }) legId!: string;
  @ApiProperty({ example: 'SKO100' }) flightNo!: string;
  @ApiProperty({ example: 'LOS' }) origin!: string;
  @ApiProperty({ example: 'ABV' }) destination!: string;
  @ApiProperty({ format: 'date' }) serviceDate!: string;
  @ApiProperty({ format: 'date-time' }) departureUtc!: string;
  @ApiProperty({ format: 'date-time' }) arrivalUtc!: string;
  @ApiProperty({ example: '07:00' }) departureLocal!: string;
  @ApiProperty({ example: '08:15' }) arrivalLocal!: string;
  @ApiProperty({ enum: LEG_STATUSES, enumName: 'LegStatus' })
  legStatus!: string;
  @ApiProperty({ enum: SEGMENT_STATUSES, enumName: 'SegmentStatus' })
  status!: string;
  @ApiProperty({ enum: FARE_CLASSES, enumName: 'FareClass' })
  fareClass!: string;
  @ApiProperty() fareMinor!: number;
  @ApiProperty({ type: String, nullable: true, example: '12A' }) seatNo!:
    string | null;
  @ApiProperty({ type: String, nullable: true, example: '9991234567890' })
  ticketNumber!: string | null;
  @ApiProperty({ type: SegmentCheckInDto }) checkIn!: SegmentCheckInDto;
}

export class LegFareRulesDto extends FareRulesDto {
  @ApiProperty({ format: 'uuid' }) legId!: string;
}

export class BookingViewDto {
  @ApiProperty({ example: 'K7XQ2M' }) locator!: string;
  @ApiProperty({ enum: BOOKING_STATUSES, enumName: 'BookingStatus' })
  status!: string;
  @ApiProperty() contactEmail!: string;
  @ApiProperty() contactLastName!: string;
  @ApiProperty() totalMinor!: number;
  @ApiProperty({ example: 'NGN' }) currency!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Pay by this time while HELD',
  })
  expiresAt!: string | null;
  @ApiProperty({ type: BookingPassengerDto, isArray: true })
  passengers!: BookingPassengerDto[];
  @ApiProperty({ type: BookingSegmentDto, isArray: true })
  segments!: BookingSegmentDto[];
  @ApiProperty({ type: LegFareRulesDto, isArray: true })
  rules!: LegFareRulesDto[];
}

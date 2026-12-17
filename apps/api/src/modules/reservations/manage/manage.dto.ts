import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BookingViewDto } from '../bookings/bookings.dto.js';
import { CardDto } from '../payments/payments.dto.js';

/* Swagger shapes for manage booking; the Zod schemas in @skyops/domain are the truth. */

export class BookingHistoryEntryDto {
  @ApiProperty({ example: 'booking.ticketed' }) action!: string;
  @ApiProperty({ format: 'date-time' }) at!: string;
}

export class RefundLineDto {
  @ApiProperty({ format: 'uuid' }) segmentId!: string;
  @ApiProperty() paidMinor!: number;
  @ApiProperty() refundMinor!: number;
  @ApiProperty({
    enum: ['REFUNDABLE', 'NON_REFUNDABLE', 'INVOLUNTARY', 'DEPARTED'],
    enumName: 'RefundBasis',
  })
  basis!: string;
}

export class RefundQuoteDto {
  @ApiProperty({ enum: ['VOLUNTARY', 'INVOLUNTARY'], enumName: 'ChangeReason' })
  reason!: string;
  @ApiProperty() refundMinor!: number;
  @ApiProperty({ description: 'What the passenger gives up' })
  forfeitMinor!: number;
  @ApiProperty({ type: [RefundLineDto] }) lines!: RefundLineDto[];
}

export class ChangeLineDto {
  @ApiProperty({ format: 'uuid' }) segmentId!: string;
  @ApiProperty() oldFareMinor!: number;
  @ApiProperty() newFareMinor!: number;
  @ApiProperty() feeMinor!: number;
  @ApiProperty({ description: 'Positive: the passenger pays more' })
  fareDifferenceMinor!: number;
  @ApiProperty() refundMinor!: number;
}

export class ChangeQuoteDto {
  @ApiProperty({ enum: ['VOLUNTARY', 'INVOLUNTARY'], enumName: 'ChangeReason' })
  reason!: string;
  @ApiProperty() feeMinor!: number;
  @ApiProperty({ description: 'Fee plus every fare increase' })
  dueMinor!: number;
  @ApiProperty() refundMinor!: number;
  @ApiProperty({ type: [ChangeLineDto] }) lines!: ChangeLineDto[];
}

export class CancelRequestDto {
  @ApiProperty({ example: 'Obi' }) lastName!: string;
  @ApiPropertyOptional({
    description:
      'The refund shown to the passenger; a different amount now is a 409',
  })
  expectedRefundMinor?: number;
}

export class CancelResultDto {
  @ApiProperty({ type: BookingViewDto }) booking!: BookingViewDto;
  @ApiProperty({ type: RefundQuoteDto }) refund!: RefundQuoteDto;
}

export class ChangeOptionDto {
  @ApiProperty({ format: 'uuid' }) legId!: string;
  @ApiProperty({ example: 'SKO100' }) flightNo!: string;
  @ApiProperty({ format: 'date' }) serviceDate!: string;
  @ApiProperty({ format: 'date-time' }) departureUtc!: string;
  @ApiProperty({ example: '07:00' }) departureLocal!: string;
  @ApiProperty({ example: '08:15' }) arrivalLocal!: string;
  @ApiProperty({ enum: ['Y', 'M', 'K', 'Q'], enumName: 'FareClass' })
  fareClass!: string;
  @ApiProperty({ type: ChangeQuoteDto }) quote!: ChangeQuoteDto;
}

export class ChangeRequestDto {
  @ApiProperty({ example: 'Obi' }) lastName!: string;
  @ApiProperty({ format: 'uuid' }) fromLegId!: string;
  @ApiProperty({ format: 'uuid' }) toLegId!: string;
  @ApiProperty({ description: 'The amount due shown to the passenger' })
  expectedDueMinor!: number;
  @ApiPropertyOptional({
    type: CardDto,
    description: 'Needed when something is due',
  })
  card?: CardDto;
}

export class ChangeResultDto {
  @ApiProperty({ type: BookingViewDto }) booking!: BookingViewDto;
  @ApiProperty({ type: ChangeQuoteDto }) quote!: ChangeQuoteDto;
}

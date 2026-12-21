import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/* Swagger shapes for rebooking offers; the types in @skyops/domain (disruption.ts) are the truth. */

const CHOICES = ['ACCEPT_PROPOSED', 'ALTERNATIVE', 'REFUND', 'VOUCHER'];

export class JourneyFlightDto {
  @ApiProperty({ format: 'uuid' }) legId!: string;
  @ApiProperty({ example: 'SKO101' }) flightNo!: string;
  @ApiProperty({ example: 'LOS' }) origin!: string;
  @ApiProperty({ example: 'ABV' }) destination!: string;
  @ApiProperty({ format: 'date-time' }) std!: string;
  @ApiProperty({ format: 'date-time' }) sta!: string;
}

export class RebookJourneyDto {
  @ApiProperty({ type: [String] }) legIds!: string[];
  @ApiProperty({ type: [JourneyFlightDto] }) flights!: JourneyFlightDto[];
  @ApiProperty({ format: 'date-time' }) arrival!: string;
  @ApiProperty({ type: String, nullable: true, example: 'LOS' }) via!:
    string | null;
}

export class PaxPassengerDto {
  @ApiProperty({ format: 'uuid' }) passengerId!: string;
  @ApiProperty({ example: 'Chiamaka Obi' }) name!: string;
  @ApiProperty({ enum: ['ADT', 'CHD', 'INF'] }) type!: 'ADT' | 'CHD' | 'INF';
}

export class RebookingOfferDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'K7XQ2M' }) locator!: string;
  @ApiProperty({
    example: 'SKO104 LOS–ABV cancelled: aircraft technical fault',
  })
  reason!: string;
  @ApiProperty({ type: RebookJourneyDto }) from!: RebookJourneyDto;
  @ApiProperty({ type: RebookJourneyDto, nullable: true })
  proposed!: RebookJourneyDto | null;
  @ApiProperty({ type: [RebookJourneyDto] }) alternatives!: RebookJourneyDto[];
  @ApiProperty({ example: 4550000 }) refundMinor!: number;
  @ApiProperty({ example: 5460000 }) voucherMinor!: number;
  @ApiProperty({ example: 'NGN' }) currency!: string;
  @ApiProperty({ format: 'date-time' }) deadline!: string;
  @ApiProperty({ enum: ['ACCEPT_PROPOSED', 'REFUND'] })
  defaultChoice!: 'ACCEPT_PROPOSED' | 'REFUND';
  @ApiProperty({ enum: CHOICES, enumName: 'OfferChoice', nullable: true })
  choice!: string | null;
  @ApiProperty({ type: RebookJourneyDto, nullable: true })
  chosen!: RebookJourneyDto | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  respondedAt!: string | null;
  @ApiProperty({ type: [PaxPassengerDto] }) passengers!: PaxPassengerDto[];
}

export class OfferResponseDto {
  @ApiPropertyOptional({
    example: 'Obi',
    description: 'Last name on the booking (not needed for staff)',
  })
  lastName?: string;
  @ApiProperty({ enum: CHOICES, enumName: 'OfferChoice' }) choice!: string;
  @ApiPropertyOptional({
    example: 0,
    description: 'For ALTERNATIVE: index into alternatives',
  })
  alternative?: number;
}

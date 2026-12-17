import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { BookingViewDto } from '../bookings/bookings.dto.js';

/* Swagger shapes for check-in; the Zod schemas in @skyops/domain (checkin.ts) are the truth. */

export class CheckInRequestDto {
  @ApiProperty({ example: 'Obi' }) lastName!: string;
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Only this flight; default: every flight whose window is open',
  })
  legId?: string;
}

export class BoardingPassDto {
  @ApiProperty({ format: 'uuid' }) segmentId!: string;
  @ApiProperty({ example: 'Ada Obi' }) passengerName!: string;
  @ApiProperty({ enum: ['ADT', 'CHD', 'INF'], enumName: 'PassengerType' })
  passengerType!: string;
  @ApiProperty({ example: 'K7XQ2M' }) locator!: string;
  @ApiProperty({ type: String, nullable: true }) ticketNumber!: string | null;
  @ApiProperty({ example: 'SKO100' }) flightNo!: string;
  @ApiProperty({ example: 'LOS' }) origin!: string;
  @ApiProperty({ example: 'ABV' }) destination!: string;
  @ApiProperty({ example: 'Lagos' }) originCity!: string;
  @ApiProperty({ example: 'Abuja' }) destinationCity!: string;
  @ApiProperty({ format: 'date' }) serviceDate!: string;
  @ApiProperty({ format: 'date-time' }) departureUtc!: string;
  @ApiProperty({ example: '07:00' }) departureLocal!: string;
  @ApiProperty({ format: 'date-time' }) boardingUtc!: string;
  @ApiProperty({ example: '06:20' }) boardingLocal!: string;
  @ApiProperty({
    type: String,
    nullable: true,
    example: 'A4',
    description: 'null until assigned (TBA)',
  })
  gate!: string | null;
  @ApiProperty({
    type: String,
    nullable: true,
    example: '12A',
    description: 'null for an infant on lap',
  })
  seatNo!: string | null;
  @ApiProperty({ enum: ['Y', 'M', 'K', 'Q'], enumName: 'FareClass' })
  fareClass!: string;
  @ApiProperty({ minimum: 1, maximum: 4 }) group!: number;
  @ApiProperty({ example: 7 }) sequence!: number;
  @ApiProperty({ description: 'BCBP-style text for the QR code' })
  qrPayload!: string;
}

export class CheckInResultDto {
  @ApiProperty({ type: BookingViewDto }) booking!: BookingViewDto;
  @ApiProperty({ type: [BoardingPassDto] }) passes!: BoardingPassDto[];
  @ApiProperty() alreadyCheckedIn!: boolean;
}

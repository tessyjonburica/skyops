import {
  ApiExtraModels,
  ApiProperty,
  ApiPropertyOptional,
  getSchemaPath,
} from '@nestjs/swagger';

/*
 * Swagger shapes for seat maps and holds. The source of truth is the Zod schemas in
 * @skyops/domain (seats.ts); these classes only document them and must mirror them.
 */

const SEAT_STATUSES = ['OPEN', 'HELD', 'SOLD', 'BLOCKED'];

export class SeatMapSeatDto {
  @ApiProperty({ example: '12A' }) seatNo!: string;
  @ApiProperty({
    enum: SEAT_STATUSES,
    enumName: 'SeatStatus',
    description: 'An expired hold reads as OPEN',
  })
  status!: string;
  @ApiProperty({ description: 'Held by the holdId passed in the query' })
  mine!: boolean;
}

@ApiExtraModels(SeatMapSeatDto)
export class SeatMapRowDto {
  @ApiProperty({ example: 12 }) row!: number;
  @ApiProperty() exit!: boolean;
  @ApiProperty() extraLegroom!: boolean;
  @ApiProperty({
    type: 'array',
    items: { allOf: [{ $ref: getSchemaPath(SeatMapSeatDto) }], nullable: true },
    description: 'In column order; null at each aisle',
  })
  seats!: Array<SeatMapSeatDto | null>;
}

export class SeatHoldDto {
  @ApiProperty({ format: 'uuid' }) holdId!: string;
  @ApiProperty({ format: 'uuid' }) legId!: string;
  @ApiProperty({ type: String, isArray: true, example: ['12A', '12B'] })
  seats!: string[];
  @ApiProperty({
    format: 'date-time',
    description: 'Seats go back on sale at this instant unless booked',
  })
  heldUntil!: string;
}

export class SeatMapDto {
  @ApiProperty({ format: 'uuid' }) legId!: string;
  @ApiProperty({ example: 'SKO100' }) flightNo!: string;
  @ApiProperty({ format: 'date', example: '2027-01-15' }) serviceDate!: string;
  @ApiProperty({ example: 'LOS' }) origin!: string;
  @ApiProperty({ example: 'ABV' }) destination!: string;
  @ApiProperty({ format: 'date-time' }) departureUtc!: string;
  @ApiProperty({ example: 'B735' }) aircraftType!: string;
  @ApiProperty({
    type: String,
    isArray: true,
    example: ['A', 'B', 'C', '', 'D', 'E', 'F'],
    description: '"" marks an aisle',
  })
  columns!: string[];
  @ApiProperty({ type: SeatMapRowDto, isArray: true }) rows!: SeatMapRowDto[];
  @ApiProperty({ description: 'Seats open for sale now' }) available!: number;
  @ApiProperty({ type: SeatHoldDto, nullable: true }) hold!: SeatHoldDto | null;
}

export class PartyDto {
  @ApiProperty({ minimum: 1, maximum: 9, example: 1 }) adults!: number;
  @ApiPropertyOptional({ minimum: 0, maximum: 8, default: 0 })
  children?: number;
  @ApiPropertyOptional({
    minimum: 0,
    maximum: 9,
    default: 0,
    description: 'Lap infants: no seat, at most one per adult',
  })
  infants?: number;
}

export class SeatHoldRequestDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Reuse to change seats or to hold the next leg under the same hold',
  })
  holdId?: string;
  @ApiProperty({ type: PartyDto }) party!: PartyDto;
  @ApiProperty({
    type: String,
    isArray: true,
    example: ['12A'],
    description: 'One seat per adult and child',
  })
  seats!: string[];
}

export class SeatConflictDto {
  @ApiProperty({ example: 409 }) status!: number;
  @ApiProperty({ example: 'Seat no longer available' }) title!: string;
  @ApiProperty() detail!: string;
  @ApiProperty({ type: String, isArray: true, example: ['12A'] })
  unavailable!: string[];
}

export class SeatReleaseDto {
  @ApiProperty({ example: 2 }) released!: number;
}

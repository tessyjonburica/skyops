import { ApiProperty } from '@nestjs/swagger';
import { BookingViewDto } from '../bookings/bookings.dto.js';

/* Swagger shapes for payments; the Zod schemas in @skyops/domain (payment.ts) are the truth. */

export class CardDto {
  @ApiProperty({
    example: '4242 4242 4242 4242',
    description: 'Test numbers only; never stored',
  })
  number!: string;
  @ApiProperty({ example: '12/30' }) expiry!: string;
  @ApiProperty({ example: 'Ada Obi' }) holder!: string;
}

export class PayRequestDto {
  @ApiProperty({ example: 'Obi' }) lastName!: string;
  @ApiProperty({ type: CardDto }) card!: CardDto;
}

export class PaymentResultDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({
    enum: ['PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED'],
    enumName: 'PaymentStatus',
  })
  status!: string;
  @ApiProperty() amountMinor!: number;
  @ApiProperty({ example: 'NGN' }) currency!: string;
  @ApiProperty({ type: String, nullable: true, example: '4242' }) cardLast4!:
    string | null;
  @ApiProperty({ type: String, nullable: true }) failureReason!: string | null;
  @ApiProperty({
    description: 'This response replays an earlier request with the same key',
  })
  replayed!: boolean;
}

export class PayResponseDto {
  @ApiProperty({ type: PaymentResultDto }) payment!: PaymentResultDto;
  @ApiProperty({ type: BookingViewDto }) booking!: BookingViewDto;
}

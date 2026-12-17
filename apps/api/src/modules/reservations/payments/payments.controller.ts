import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConflictResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { IdempotencyKey, Locator, PayRequest } from '@skyops/domain';
import { parseOr400 } from '../../../http/zod-body.js';
import {
  CurrentUser,
  OptionalAuth,
  type AccessClaims,
} from '../../platform/index.js';
import { PayRequestDto, PayResponseDto } from './payments.dto.js';
import { PaymentsService, type PayResponse } from './payments.service.js';

@ApiTags('reservations')
@Controller('bookings')
export class PaymentsController {
  constructor(
    @Inject(PaymentsService) private readonly payments: PaymentsService,
  ) {}

  @Post(':locator/pay')
  @HttpCode(200)
  @OptionalAuth()
  @ApiOperation({
    summary: 'Pay for a held booking (simulated card)',
    description:
      'Safe to retry: the same Idempotency-Key always returns the first result and never charges twice. On success the booking is ticketed. Test cards: 4242 4242 4242 4242 approves, 4000 0000 0000 0002 declines.',
  })
  @ApiParam({ name: 'locator', example: 'K7XQ2M' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'A new UUID per payment attempt',
  })
  @ApiBody({ type: PayRequestDto })
  @ApiOkResponse({ type: PayResponseDto })
  @ApiResponse({
    status: 402,
    description: 'Declined; try another card with a new key',
  })
  @ApiConflictResponse({ description: 'Booking expired or already paid' })
  @ApiUnprocessableEntityResponse({
    description: 'Key already used for another booking',
  })
  pay(
    @Param('locator') locator: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: unknown,
    @CurrentUser() user: AccessClaims | undefined,
  ): Promise<PayResponse> {
    return this.payments.pay(
      parseOr400(Locator, locator, 'Invalid booking reference'),
      parseOr400(IdempotencyKey, key ?? '', 'Idempotency-Key header required'),
      parseOr400(PayRequest, body, 'Invalid payment'),
      user?.sub ?? null,
    );
  }
}

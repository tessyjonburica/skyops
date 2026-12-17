import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  BookingLookupQuery,
  CancelRequest,
  ChangeOptionsQuery,
  ChangeRequest,
  Locator,
  type BookingHistoryEntry,
  type CancelResult,
  type ChangeOption,
  type ChangeResult,
  type RefundQuote,
} from '@skyops/domain';
import { parseOr400 } from '../../../http/zod-body.js';
import {
  CurrentUser,
  OptionalAuth,
  type AccessClaims,
} from '../../platform/index.js';
import {
  BookingHistoryEntryDto,
  CancelRequestDto,
  CancelResultDto,
  ChangeOptionDto,
  ChangeRequestDto,
  ChangeResultDto,
  RefundQuoteDto,
} from './manage.dto.js';
import { ManageBookingService } from './manage.service.js';

const locatorOf = (raw: string) =>
  parseOr400(Locator, raw, 'Invalid booking reference');

/** Manage booking: anyone with the locator and a last name on it. Rate limited per IP. */
@ApiTags('reservations')
@Controller('bookings')
@UseGuards(ThrottlerGuard)
@ApiTooManyRequestsResponse({
  description: 'Too many lookups from this address',
})
export class ManageBookingController {
  constructor(
    @Inject(ManageBookingService) private readonly manage: ManageBookingService,
  ) {}

  @Get(':locator/history')
  @ApiOperation({ summary: 'Status history of a booking' })
  @ApiParam({ name: 'locator', example: 'K7XQ2M' })
  @ApiQuery({ name: 'lastName', example: 'Obi' })
  @ApiOkResponse({ type: [BookingHistoryEntryDto] })
  @ApiNotFoundResponse({ description: 'Unknown booking or wrong last name' })
  history(
    @Param('locator') locator: string,
    @Query() query: unknown,
  ): Promise<BookingHistoryEntry[]> {
    return this.manage.history(
      locatorOf(locator),
      parseOr400(BookingLookupQuery, query, 'Invalid lookup').lastName,
    );
  }

  @Post(':locator/cancel/quote')
  @HttpCode(200)
  @ApiOperation({
    summary: 'What cancelling would refund',
    description:
      'Refundable fares come back in full, non-refundable ones are forfeited; a trip the airline disrupted is refunded in full.',
  })
  @ApiParam({ name: 'locator', example: 'K7XQ2M' })
  @ApiBody({ type: CancelRequestDto })
  @ApiOkResponse({ type: RefundQuoteDto })
  quoteCancel(
    @Param('locator') locator: string,
    @Body() body: unknown,
  ): Promise<RefundQuote> {
    return this.manage.cancelQuote(
      locatorOf(locator),
      parseOr400(CancelRequest, body, 'Invalid cancellation').lastName,
    );
  }

  @Post(':locator/cancel')
  @HttpCode(200)
  @OptionalAuth()
  @ApiOperation({ summary: 'Cancel the whole booking' })
  @ApiParam({ name: 'locator', example: 'K7XQ2M' })
  @ApiBody({ type: CancelRequestDto })
  @ApiOkResponse({ type: CancelResultDto })
  @ApiConflictResponse({
    description:
      'Too close to departure, already closed, or the refund changed',
  })
  cancel(
    @Param('locator') locator: string,
    @Body() body: unknown,
    @CurrentUser() user: AccessClaims | undefined,
  ): Promise<CancelResult> {
    return this.manage.cancel(
      locatorOf(locator),
      parseOr400(CancelRequest, body, 'Invalid cancellation'),
      user?.sub ?? null,
    );
  }

  @Get(':locator/change-options')
  @ApiOperation({
    summary: 'Other flights to change to, with what each costs',
    description: `Same route, up to 3 days either side.`,
  })
  @ApiParam({ name: 'locator', example: 'K7XQ2M' })
  @ApiQuery({ name: 'lastName', example: 'Obi' })
  @ApiQuery({ name: 'legId', description: 'The flight to change' })
  @ApiOkResponse({ type: [ChangeOptionDto] })
  changeOptions(
    @Param('locator') locator: string,
    @Query() query: unknown,
  ): Promise<ChangeOption[]> {
    return this.manage.changeOptions(
      locatorOf(locator),
      parseOr400(ChangeOptionsQuery, query, 'Invalid change'),
    );
  }

  @Post(':locator/change')
  @HttpCode(200)
  @OptionalAuth()
  @ApiOperation({
    summary: 'Move everyone on one flight to another flight on the same route',
    description:
      'Fees follow the fare rules; involuntary changes (disrupted bookings) are free. Seats are assigned together from the front.',
  })
  @ApiParam({ name: 'locator', example: 'K7XQ2M' })
  @ApiBody({ type: ChangeRequestDto })
  @ApiOkResponse({ type: ChangeResultDto })
  @ApiResponse({ status: 402, description: 'Card needed, or declined' })
  @ApiConflictResponse({
    description:
      'Too late, checked in, connecting, sold out or the price changed',
  })
  change(
    @Param('locator') locator: string,
    @Body() body: unknown,
    @CurrentUser() user: AccessClaims | undefined,
  ): Promise<ChangeResult> {
    return this.manage.change(
      locatorOf(locator),
      parseOr400(ChangeRequest, body, 'Invalid change'),
      user?.sub ?? null,
    );
  }
}

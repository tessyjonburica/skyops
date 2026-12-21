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
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  BookingLookupQuery,
  Locator,
  OfferResponse,
  type RebookingOfferView,
} from '@skyops/domain';
import { z } from 'zod';
import { parseOr400 } from '../../../http/zod-body.js';
import {
  CurrentUser,
  OptionalAuth,
  type AccessClaims,
} from '../../platform/index.js';
import { BookingsService } from '../bookings/bookings.service.js';
import { OfferResponseDto, RebookingOfferDto } from './recovery.dto.js';
import { RecoveryBookingsService } from './recovery-bookings.service.js';

const STAFF = new Set(['AGENT', 'OPS_CONTROLLER', 'ADMIN']);

/**
 * Rebooking offers after a disruption: the passenger keeps the new flight, picks another, or
 * takes a refund or voucher before the deadline. Booking reference and last name, like manage
 * booking; staff can act for the passenger.
 */
@ApiTags('reservations')
@Controller('bookings/:locator/offers')
@UseGuards(ThrottlerGuard)
@ApiTooManyRequestsResponse({
  description: 'Too many lookups from this address',
})
export class OffersController {
  constructor(
    @Inject(RecoveryBookingsService)
    private readonly recovery: RecoveryBookingsService,
    @Inject(BookingsService) private readonly bookings: BookingsService,
  ) {}

  @Get()
  @OptionalAuth()
  @ApiOperation({ summary: 'Rebooking offers on a booking' })
  @ApiParam({ name: 'locator', example: 'K7XQ2M' })
  @ApiQuery({ name: 'lastName', required: false, example: 'Obi' })
  @ApiOkResponse({ type: [RebookingOfferDto] })
  @ApiNotFoundResponse({
    description: 'No booking with that reference and last name',
  })
  async list(
    @Param('locator') locator: string,
    @Query() query: Record<string, unknown>,
    @CurrentUser() user: AccessClaims | undefined,
  ): Promise<RebookingOfferView[]> {
    const pnr = await this.access(locator, query['lastName'], user);
    return this.recovery.offersFor(pnr);
  }

  @Post(':id')
  @HttpCode(200)
  @OptionalAuth()
  @ApiOperation({
    summary: 'Answer a rebooking offer',
    description:
      'Keep the proposed flight, pick one of the alternatives, or take a refund or a voucher. Involuntary, so it is always free.',
  })
  @ApiParam({ name: 'locator', example: 'K7XQ2M' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ type: OfferResponseDto })
  @ApiOkResponse({ type: RebookingOfferDto })
  @ApiConflictResponse({
    description: 'Already answered, deadline passed, or the flight filled up',
  })
  async respond(
    @Param('locator') locator: string,
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: AccessClaims | undefined,
  ): Promise<RebookingOfferView> {
    const req = parseOr400(OfferResponse, body, 'Invalid answer');
    const pnr = await this.access(locator, req.lastName, user);
    return this.recovery.respond(
      pnr,
      parseOr400(z.uuid(), id, 'Invalid offer id'),
      req,
      user?.sub ?? null,
    );
  }

  /** Staff go straight in; anyone else needs the booking's last name. */
  private async access(
    locator: string,
    lastName: unknown,
    user: AccessClaims | undefined,
  ): Promise<string> {
    const pnr = parseOr400(Locator, locator, 'Invalid booking reference');
    if (user && STAFF.has(user.role)) {
      await this.bookings.view(pnr);
      return pnr;
    }
    const q = parseOr400(BookingLookupQuery, { lastName }, 'Invalid lookup');
    await this.bookings.lookup(pnr, q.lastName);
    return pnr;
  }
}

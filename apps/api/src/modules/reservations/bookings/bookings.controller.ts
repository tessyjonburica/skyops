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
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import {
  BookingLookupQuery,
  BookingQuoteRequest,
  CreateBookingRequest,
  Locator,
  type BookingQuote,
  type BookingView,
} from '@skyops/domain';
import { parseOr400 } from '../../../http/zod-body.js';
import {
  CurrentUser,
  OptionalAuth,
  type AccessClaims,
} from '../../platform/index.js';
import {
  BookingQuoteDto,
  BookingQuoteRequestDto,
  BookingViewDto,
  CreateBookingRequestDto,
} from './bookings.dto.js';
import { BookingsService } from './bookings.service.js';

@ApiTags('reservations')
@Controller('bookings')
export class BookingsController {
  constructor(
    @Inject(BookingsService) private readonly bookings: BookingsService,
  ) {}

  @Post('quote')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Price a trip for a party',
    description:
      'Cheapest fare class with room for every seated passenger on each leg, with its rules.',
  })
  @ApiBody({ type: BookingQuoteRequestDto })
  @ApiOkResponse({ type: BookingQuoteDto })
  @ApiConflictResponse({ description: 'Sold out, or sales closed' })
  quote(@Body() body: unknown): Promise<BookingQuote> {
    return this.bookings.quote(
      parseOr400(BookingQuoteRequest, body, 'Invalid quote'),
    );
  }

  @Post()
  @OptionalAuth()
  @ApiOperation({
    summary: 'Book held seats',
    description:
      'Creates a HELD booking (PNR) from a seat hold: passengers, segments, seats sold and fare inventory taken in one transaction. Pay within 30 minutes or it expires. No account needed.',
  })
  @ApiBody({ type: CreateBookingRequestDto })
  @ApiCreatedResponse({ type: BookingViewDto })
  @ApiConflictResponse({
    description: 'Seat hold expired, sold out, fare changed or sales closed',
  })
  create(
    @Body() body: unknown,
    @CurrentUser() user: AccessClaims | undefined,
  ): Promise<BookingView> {
    return this.bookings.create(
      parseOr400(CreateBookingRequest, body, 'Invalid booking'),
      user?.sub ?? null,
    );
  }

  @Get(':locator')
  @UseGuards(ThrottlerGuard)
  @ApiTooManyRequestsResponse({
    description: 'Too many lookups from this address',
  })
  @ApiOperation({
    summary: 'Find a booking by reference and last name',
    description: 'Unknown reference and wrong last name give the same 404.',
  })
  @ApiParam({ name: 'locator', example: 'K7XQ2M' })
  @ApiQuery({ name: 'lastName', example: 'Obi' })
  @ApiOkResponse({ type: BookingViewDto })
  @ApiNotFoundResponse({
    description: 'No booking with that reference and last name',
  })
  lookup(
    @Param('locator') locator: string,
    @Query() query: Record<string, unknown>,
  ): Promise<BookingView> {
    return this.bookings.lookup(
      parseOr400(Locator, locator, 'Invalid booking reference'),
      parseOr400(BookingLookupQuery, query, 'Invalid lookup').lastName,
    );
  }
}

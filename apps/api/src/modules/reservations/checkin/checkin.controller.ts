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
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import {
  BookingLookupQuery,
  CheckInRequest,
  Locator,
  type BoardingPass,
  type CheckInResult,
} from '@skyops/domain';
import { parseOr400 } from '../../../http/zod-body.js';
import {
  CurrentUser,
  OptionalAuth,
  type AccessClaims,
} from '../../platform/index.js';
import {
  BoardingPassDto,
  CheckInRequestDto,
  CheckInResultDto,
} from './checkin.dto.js';
import { CheckInService } from './checkin.service.js';

@ApiTags('reservations')
@Controller('bookings')
@UseGuards(ThrottlerGuard)
export class CheckInController {
  constructor(
    @Inject(CheckInService) private readonly checkin: CheckInService,
  ) {}

  @Post(':locator/checkin')
  @HttpCode(200)
  @OptionalAuth()
  @ApiOperation({
    summary: 'Check in online and get boarding passes',
    description:
      'Open from 24 h to 1 h before departure (sim clock). Checks in every passenger on every flight whose window is open, or only `legId`. Safe to repeat: a second call returns the same passes.',
  })
  @ApiParam({ name: 'locator', example: 'K7XQ2M' })
  @ApiBody({ type: CheckInRequestDto })
  @ApiOkResponse({ type: CheckInResultDto })
  @ApiNotFoundResponse({ description: 'Unknown booking or wrong last name' })
  @ApiConflictResponse({
    description: 'Not paid, window not open yet, or closed',
  })
  checkIn(
    @Param('locator') locator: string,
    @Body() body: unknown,
    @CurrentUser() user: AccessClaims | undefined,
  ): Promise<CheckInResult> {
    return this.checkin.checkIn(
      parseOr400(Locator, locator, 'Invalid booking reference'),
      parseOr400(CheckInRequest, body, 'Invalid check-in'),
      user?.sub ?? null,
    );
  }

  @Get(':locator/boarding-passes')
  @ApiOperation({ summary: 'Boarding passes of checked-in passengers' })
  @ApiParam({ name: 'locator', example: 'K7XQ2M' })
  @ApiQuery({ name: 'lastName', example: 'Obi' })
  @ApiOkResponse({ type: [BoardingPassDto] })
  @ApiNotFoundResponse({ description: 'Unknown booking or wrong last name' })
  passes(
    @Param('locator') locator: string,
    @Query() query: unknown,
  ): Promise<BoardingPass[]> {
    return this.checkin.passes(
      parseOr400(Locator, locator, 'Invalid booking reference'),
      parseOr400(BookingLookupQuery, query, 'Invalid lookup').lastName,
    );
  }
}

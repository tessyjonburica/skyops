import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { SeatHoldRequest, type SeatHold, type SeatMap } from '@skyops/domain';
import { z } from 'zod';
import {
  SeatConflictDto,
  SeatHoldDto,
  SeatHoldRequestDto,
  SeatMapDto,
  SeatReleaseDto,
} from './seat-map.dto.js';
import { SeatMapService } from './seat-map.service.js';

const Uuid = z.uuid();

function parse<T>(schema: z.ZodType<T>, value: unknown, title: string): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new BadRequestException({
      status: 400,
      title,
      detail: parsed.error.issues.map((i) => i.message).join('; '),
      errors: parsed.error.issues.map((i) => ({
        path: i.path,
        message: i.message,
      })),
    });
  }
  return parsed.data;
}

@ApiTags('reservations')
@Controller('legs/:legId')
@ApiParam({ name: 'legId', format: 'uuid' })
export class SeatMapController {
  constructor(@Inject(SeatMapService) private readonly seats: SeatMapService) {}

  @Get('seatmap')
  @ApiOperation({
    summary: 'Seat map for a flight leg',
    description:
      'Every seat with OPEN, HELD, SOLD or BLOCKED. Pass your holdId to see which held seats are yours.',
  })
  @ApiQuery({ name: 'holdId', required: false, format: 'uuid' })
  @ApiOkResponse({ type: SeatMapDto })
  @ApiNotFoundResponse({ description: 'Unknown leg, or seats not on sale yet' })
  seatMap(
    @Param('legId') legId: string,
    @Query('holdId') holdId?: string,
  ): Promise<SeatMap> {
    return this.seats.seatMap(
      parse(Uuid, legId, 'Invalid flight leg id'),
      holdId === undefined ? undefined : parse(Uuid, holdId, 'Invalid hold id'),
    );
  }

  @Post('seats/hold')
  @ApiOperation({
    summary: 'Hold seats for 10 minutes',
    description:
      'All or nothing. Re-posting with the same holdId swaps the seats and restarts the 10 minutes; the hold id can be reused on the other legs of the trip.',
  })
  @ApiBody({ type: SeatHoldRequestDto })
  @ApiCreatedResponse({ type: SeatHoldDto })
  @ApiBadRequestResponse({ description: 'Invalid party or seat list' })
  @ApiConflictResponse({
    type: SeatConflictDto,
    description: 'A seat is taken, or sales have closed',
  })
  @ApiNotFoundResponse({ description: 'Unknown leg' })
  hold(
    @Param('legId') legId: string,
    @Body() body: unknown,
  ): Promise<SeatHold> {
    return this.seats.hold(
      parse(Uuid, legId, 'Invalid flight leg id'),
      parse(SeatHoldRequest, body, 'Invalid seat hold'),
    );
  }

  @Delete('seats/hold/:holdId')
  @HttpCode(200)
  @ApiOperation({ summary: 'Release held seats on this leg' })
  @ApiParam({ name: 'holdId', format: 'uuid' })
  @ApiOkResponse({ type: SeatReleaseDto })
  release(
    @Param('legId') legId: string,
    @Param('holdId') holdId: string,
  ): Promise<{ released: number }> {
    return this.seats.release(
      parse(Uuid, legId, 'Invalid flight leg id'),
      parse(Uuid, holdId, 'Invalid hold id'),
    );
  }
}

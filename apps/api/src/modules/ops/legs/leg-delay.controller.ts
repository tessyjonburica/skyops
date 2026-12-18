import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Param,
  Post,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import { LegDelayRequest } from '@skyops/domain';
import { z } from 'zod';
import { PrismaService } from '../../../database/prisma.service.js';
import { parseOr400 } from '../../../http/zod-body.js';
import {
  Auth,
  CurrentUser,
  OutboxRelay,
  type AccessClaims,
} from '../../platform/index.js';
import { FlightLegsService } from '../../schedule/index.js';

export class LegDelayRequestDto {
  @ApiProperty({ minimum: 1, maximum: 1440, example: 180 }) minutes!: number;
  @ApiProperty({ example: 'Late inbound aircraft' }) cause!: string;
}

export class LegDelayResultDto {
  @ApiProperty({ format: 'uuid' }) legId!: string;
  @ApiProperty({ format: 'uuid' }) disruptionId!: string;
  @ApiProperty({ format: 'date-time' }) etd!: string;
  @ApiProperty({ format: 'date-time' }) eta!: string;
  @ApiProperty() version!: number;
}

/**
 * Minimal ops action for Phase 2: delay a flight. The leg's new times go out as a `leg.delayed`
 * event; the crew module re-checks everyone rostered on it, so a late flight can turn a legal
 * crew illegal. The full ops board (Phase 3) builds on this.
 */
@ApiTags('ops')
@Controller('ops/legs')
export class LegDelayController {
  constructor(
    @Inject(FlightLegsService) private readonly legs: FlightLegsService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(OutboxRelay) private readonly outbox: OutboxRelay,
  ) {}

  @Post(':id/delay')
  @HttpCode(200)
  @Auth('OPS_CONTROLLER', 'ADMIN')
  @ApiOperation({
    summary: 'Delay a flight',
    description:
      'Sets ETD/ETA `minutes` after schedule, marks the leg DELAYED and records a disruption. Crew legality is re-checked straight after.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ type: LegDelayRequestDto })
  @ApiOkResponse({ type: LegDelayResultDto })
  @ApiNotFoundResponse({ description: 'No such flight' })
  @ApiConflictResponse({
    description: 'Already departed, cancelled, or changed by someone else',
  })
  async delay(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: AccessClaims | undefined,
  ): Promise<LegDelayResultDto> {
    const legId = parseOr400(z.uuid(), id, 'Invalid flight id');
    const req = parseOr400(LegDelayRequest, body, 'Invalid delay');
    const result = await this.legs.delay({
      legId,
      minutes: req.minutes,
      cause: req.cause,
      actorId: user?.sub ?? null,
    });
    const disruption = await this.prisma.disruption.create({
      data: {
        legId,
        type: 'DELAY',
        minutes: req.minutes,
        cause: req.cause,
        source: 'MANUAL',
      },
    });
    this.outbox.nudge();
    return {
      legId,
      disruptionId: disruption.id,
      etd: result.etd.toISOString(),
      eta: result.eta.toISOString(),
      version: result.version,
    };
  }
}

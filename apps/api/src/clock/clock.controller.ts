import { Body, Controller, Get, HttpCode, Inject, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { ClockChange, SwitchableClock, type ClockState } from '@skyops/domain';
import { parseOr400 } from '../http/zod-body.js';
import { Auth } from '../modules/platform/index.js';
import { CLOCK } from './clock.token.js';

class ClockStateDto {
  @ApiProperty({ format: 'date-time', example: '2027-01-15T13:35:00.000Z' })
  now!: string;
  @ApiProperty({ enum: ['live', 'sim'], enumName: 'ClockMode' }) mode!: string;
  @ApiProperty({ example: 10 }) speed!: number;
}

class ClockChangeDto {
  @ApiPropertyOptional({ enum: ['live', 'sim'], enumName: 'ClockMode' })
  mode?: string;
  @ApiPropertyOptional({ enum: [1, 10, 60] }) speed?: number;
  @ApiPropertyOptional({
    format: 'date-time',
    example: '2027-01-15T14:35:00+01:00',
  })
  jumpTo?: string;
}

@ApiTags('clock')
@Controller('clock')
export class ClockController {
  constructor(@Inject(CLOCK) private readonly clock: SwitchableClock) {}

  @Get()
  @ApiOperation({ summary: 'The business clock everyone reads (live or sim)' })
  @ApiOkResponse({ type: ClockStateDto })
  read(): ClockState {
    return this.clock.state();
  }

  @Post()
  @HttpCode(200)
  @Auth('OPS_CONTROLLER', 'ADMIN')
  @ApiOperation({
    summary: 'Switch live/sim, set the speed or jump to a time',
    description:
      'Speed is 1, 10 or 60. Speed or jumpTo switch to sim; mode "live" returns to wall time. Holds, payment windows, check-in windows and leg generation all follow this clock.',
  })
  @ApiBody({ type: ClockChangeDto })
  @ApiOkResponse({ type: ClockStateDto })
  @ApiBadRequestResponse({ description: 'Invalid change' })
  change(@Body() body: unknown): ClockState {
    return this.clock.apply(
      parseOr400(ClockChange, body, 'Invalid clock change'),
    );
  }
}

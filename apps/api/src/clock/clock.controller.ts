import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SimulationClock, type Clock } from '@skyops/domain';
import { Auth } from '../modules/platform/index.js';
import { z } from 'zod';
import { CLOCK } from './clock.token.js';

const ClockChange = z
  .object({
    speed: z.number().positive().max(600).optional(),
    jumpTo: z.iso.datetime().optional(),
  })
  .refine(
    (v) => v.speed !== undefined || v.jumpTo !== undefined,
    'Give speed, jumpTo or both',
  );

@ApiTags('clock')
@Controller('clock')
export class ClockController {
  constructor(@Inject(CLOCK) private readonly clock: Clock) {}

  @Get()
  read() {
    const sim = this.clock instanceof SimulationClock;
    return {
      now: this.clock.now().toISOString(),
      mode: sim ? 'sim' : 'live',
      speed: sim ? this.clock.currentSpeed : 1,
    };
  }

  @Post()
  @Auth('OPS_CONTROLLER', 'ADMIN')
  change(@Body() body: unknown) {
    if (!(this.clock instanceof SimulationClock)) {
      throw new BadRequestException(
        'The clock is live. Start the API with CLOCK_MODE=sim.',
      );
    }
    const parsed = ClockChange.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues);
    if (parsed.data.jumpTo) this.clock.jumpTo(new Date(parsed.data.jumpTo));
    if (parsed.data.speed) this.clock.setSpeed(parsed.data.speed);
    return this.read();
  }
}

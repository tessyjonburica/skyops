import {
  Controller,
  Get,
  Inject,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Clock } from '@skyops/domain';
import { CLOCK } from '../clock/clock.token.js';
import { PrismaService } from '../database/prisma.service.js';

@ApiTags('health')
@Controller()
export class HealthController {
  constructor(
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly prisma: PrismaService,
  ) {}

  /** Liveness: the process is up. Used by Render and the web app's wake-up screen. */
  @Get('health')
  health() {
    return {
      status: 'ok',
      service: 'skyops-api',
      time: this.clock.now().toISOString(),
    };
  }

  /** Readiness: the database answers. Slow on the first call while Neon wakes up. */
  @Get('ready')
  async ready() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'ready' };
    } catch {
      throw new ServiceUnavailableException({ status: 'database unavailable' });
    }
  }
}

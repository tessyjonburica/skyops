import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { ClockModule } from './clock/clock.module.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { DemoModule } from './demo/demo.module.js';
import { HealthController } from './health/health.controller.js';
import { ProblemDetailsFilter } from './http/problem-details.filter.js';
import { JobsModule } from './jobs/jobs.module.js';
import { CrewModule } from './modules/crew/index.js';
import { DisruptionModule } from './modules/disruption/index.js';
import { OpsModule } from './modules/ops/index.js';
import { PlatformModule } from './modules/platform/index.js';
import { ReservationsModule } from './modules/reservations/index.js';
import { ScheduleModule } from './modules/schedule/index.js';

@Module({
  imports: [
    // Shared infrastructure
    ConfigModule,
    ClockModule,
    DatabaseModule,
    // Per-IP limits for booking lookups (PNR enumeration), applied with ThrottlerGuard.
    // Sign-in has its own, tighter limit (SignInThrottle).
    ThrottlerModule.forRoot({
      throttlers: [{ ttl: 60_000, limit: 30 }],
      errorMessage: 'Too many booking lookups. Wait a minute and try again.',
    }),
    // Domain modules (one per airline system)
    PlatformModule,
    ScheduleModule,
    ReservationsModule,
    CrewModule,
    OpsModule,
    DisruptionModule,
    // Cross-module background jobs
    JobsModule,
    DemoModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_FILTER, useClass: ProblemDetailsFilter }],
})
export class AppModule {}

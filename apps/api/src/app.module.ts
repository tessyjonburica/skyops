import { Module } from '@nestjs/common';
import { ClockModule } from './clock/clock.module.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health/health.controller.js';
import { CrewModule } from './modules/crew/crew.module.js';
import { DisruptionModule } from './modules/disruption/disruption.module.js';
import { OpsModule } from './modules/ops/ops.module.js';
import { PlatformModule } from './modules/platform/platform.module.js';
import { ReservationsModule } from './modules/reservations/reservations.module.js';
import { ScheduleModule } from './modules/schedule/schedule.module.js';

@Module({
  imports: [
    // Shared infrastructure
    ConfigModule,
    ClockModule,
    DatabaseModule,
    // Domain modules (one per airline system)
    PlatformModule,
    ScheduleModule,
    ReservationsModule,
    CrewModule,
    OpsModule,
    DisruptionModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}

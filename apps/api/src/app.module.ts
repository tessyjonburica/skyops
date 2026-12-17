import { Module } from '@nestjs/common';
import { ClockModule } from './clock/clock.module.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health/health.controller.js';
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

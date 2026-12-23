import { Module } from '@nestjs/common';
import { CrewModule } from '../modules/crew/index.js';
import { DisruptionModule } from '../modules/disruption/index.js';
import { OpsModule } from '../modules/ops/index.js';
import { ReservationsModule } from '../modules/reservations/index.js';
import { ScheduleModule } from '../modules/schedule/index.js';
import { Activity } from '../http/activity.js';
import { FlightLegsJob } from './flight-legs.job.js';
import { KeepAwakeJob } from './keep-awake.job.js';
import { OutboxJob } from './outbox.job.js';

/** Background jobs that span modules. They call modules' public services only. */
@Module({
  imports: [
    ScheduleModule,
    ReservationsModule,
    CrewModule,
    OpsModule,
    DisruptionModule,
  ],
  providers: [Activity, FlightLegsJob, KeepAwakeJob, OutboxJob],
})
export class JobsModule {}

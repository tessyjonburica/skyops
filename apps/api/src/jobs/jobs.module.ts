import { Module } from '@nestjs/common';
import { ReservationsModule } from '../modules/reservations/index.js';
import { ScheduleModule } from '../modules/schedule/index.js';
import { FlightLegsJob } from './flight-legs.job.js';

/** Background jobs that span modules. They call modules' public services only. */
@Module({
  imports: [ScheduleModule, ReservationsModule],
  providers: [FlightLegsJob],
})
export class JobsModule {}

// Public API of the schedule module. Other modules import only from here.
export { ScheduleModule } from './schedule.module.js';
export { FlightLegsService } from './flight-legs.service.js';
export {
  LEG_HORIZON_DAYS,
  findFlightLegs,
  generateFlightLegs,
  type LegQuery,
  type LegSummary,
} from './flight-legs.js';

// Public API of the schedule module. Other modules import only from here.
export { ScheduleModule } from './schedule.module.js';
export { FlightLegsService } from './flight-legs.service.js';
export {
  LEG_HORIZON_DAYS,
  findAircraftCabins,
  findFlightLegs,
  generateFlightLegs,
  getFlightLegs,
  type AircraftCabin,
  type LegQuery,
  type LegSummary,
} from './flight-legs.js';
export { plannedAircraftType } from './gauge.js';
export { resetFlightLegs, seedNetwork } from './demo-network.js';

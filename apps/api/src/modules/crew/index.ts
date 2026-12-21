// Public API of the crew module. Other modules import only from here.
export { CrewModule } from './crew.module.js';
export { RosterService, type LegalityChange } from './roster/roster.service.js';
export { savePairings } from './pairings/pairings.js';
export { seedCrew, wipeCrew } from './demo-crew.js';
export {
  CrewRecoveryService,
  type IllegalDuty,
  type ReplacementBefore,
} from './recovery/crew-recovery.service.js';

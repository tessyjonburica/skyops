import type {
  AssignmentRecord,
  CrewRecord,
} from '../roster/roster-legality.js';
import { replacementCandidates } from './replacement-search.js';

const t = (dayHhmm: string) => new Date(`2027-01-${dayHhmm}:00Z`);

const person = (id: string, over: Partial<CrewRecord> = {}): CrewRecord => ({
  id,
  staffNo: `SK${id}`,
  firstName: id,
  lastName: 'Crew',
  rank: 'CAPTAIN',
  baseIata: 'LOS',
  qualifications: ['B735'],
  licenceExpiry: t('31T00:00'),
  ...over,
});

const duty = (
  id: string,
  crewId: string,
  dutyType: AssignmentRecord['dutyType'],
  from: string,
  to: string,
  pairingId?: string,
): AssignmentRecord => ({
  id,
  crewId,
  dutyType,
  startAt: t(from),
  endAt: t(to),
  acknowledgedAt: null,
  pairing: pairingId ? { id: pairingId, code: pairingId, legIds: [] } : null,
});

describe('replacement search order', () => {
  const target = duty('t', 'timedOut', 'FLIGHT', '16T06:00', '16T14:00', 'P1');

  it('takes standby first, then a day off, and skips anyone flying or of another rank or base', () => {
    const crew = [
      person('timedOut'),
      person('off1'),
      person('standby'),
      person('flying'),
      person('fo', { rank: 'FIRST_OFFICER' }),
      person('abv', { baseIata: 'ABV' }),
      person('free'),
    ];
    const assignments = [
      target,
      duty('o', 'off1', 'OFF', '15T23:00', '16T23:00'),
      duty('s', 'standby', 'STANDBY', '16T05:00', '16T17:00'),
      duty('f', 'flying', 'FLIGHT', '16T08:00', '16T12:00', 'P2'),
      duty('f2', 'flying', 'STANDBY', '16T05:00', '16T07:00'),
      duty('fo', 'fo', 'STANDBY', '16T05:00', '16T17:00'),
      duty('abv', 'abv', 'STANDBY', '16T05:00', '16T17:00'),
    ];
    const found = replacementCandidates({
      target,
      rank: 'CAPTAIN',
      base: 'LOS',
      crew,
      assignments,
    });
    expect(found.map((c) => [c.crew.id, c.source, c.freed.id])).toEqual([
      ['standby', 'STANDBY', 's'],
      ['off1', 'DAY_OFF', 'o'],
    ]);
  });

  it('does not call out a standby whose window has ended before report', () => {
    const found = replacementCandidates({
      target,
      rank: 'CAPTAIN',
      base: 'LOS',
      crew: [person('early')],
      assignments: [duty('e', 'early', 'STANDBY', '15T05:00', '15T17:00')],
    });
    expect(found).toEqual([]);
  });
});

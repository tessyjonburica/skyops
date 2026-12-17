import { describe, expect, it } from 'vitest';
import { CABIN_CREW_BASIC, FAA_PART_117_SIMPLIFIED, checkDuty, problems } from './index.js';
import type { CrewContext, Duty } from './index.js';

// Lagos is UTC+1 all year (no daylight saving), which keeps local times easy to read.
const TZ = 'Africa/Lagos';
const at = (isoLocal: string): Date => new Date(`${isoLocal}+01:00`);

const duty = (report: string, release: string, flightMinutes: number, segments: number): Duty => ({
  reportAt: at(report),
  releaseAt: at(release),
  flightMinutes,
  segments,
});

const rested: CrewContext = {
  timeZone: TZ,
  // Long rest before the test day, so only the rule under test can fail.
  history: [duty('2027-01-10T06:00', '2027-01-10T14:00', 300, 2)],
};

const rules = FAA_PART_117_SIMPLIFIED;

describe('flight duty period (Table B)', () => {
  it('allows 14h for a 07:00 report with 2 legs', () => {
    const r = checkDuty(duty('2027-01-15T07:00', '2027-01-15T20:00', 400, 2), rested, rules);
    expect(r.findings.find((f) => f.rule === 'FDP')?.limitMinutes).toBe(14 * 60);
    expect(r.verdict).not.toBe('ILLEGAL');
  });

  it('flags a 06:30 report with 4 legs running past 12h', () => {
    const r = checkDuty(duty('2027-01-15T06:30', '2027-01-15T20:10', 420, 4), rested, rules);
    const fdp = r.findings.find((f) => f.rule === 'FDP');
    expect(fdp?.verdict).toBe('ILLEGAL');
    expect(fdp?.message).toBe(
      'FDP would be 13h40m; limit for a 06:30 report with 4 legs is 12h00m.',
    );
    expect(r.verdict).toBe('ILLEGAL');
  });

  it('uses the 7+ column for 9 legs', () => {
    const r = checkDuty(duty('2027-01-15T07:00', '2027-01-15T18:00', 420, 9), rested, rules);
    expect(r.findings.find((f) => f.rule === 'FDP')?.limitMinutes).toBe(11.5 * 60);
  });

  it('takes 30 minutes off when not acclimated', () => {
    const r = checkDuty(
      duty('2027-01-15T07:00', '2027-01-15T19:00', 400, 1),
      { ...rested, acclimated: false },
      rules,
    );
    expect(r.findings.find((f) => f.rule === 'FDP')?.limitMinutes).toBe(14 * 60 - 30);
  });

  it('warns within 60 minutes of the limit', () => {
    const r = checkDuty(duty('2027-01-15T07:00', '2027-01-15T20:30', 400, 2), rested, rules);
    expect(r.findings.find((f) => f.rule === 'FDP')?.verdict).toBe('WARNING');
  });
});

describe('flight time (Table A)', () => {
  it('limits a night report to 8 hours of flying', () => {
    const r = checkDuty(
      duty('2027-01-15T21:00', '2027-01-16T06:30', 8 * 60 + 20, 1),
      rested,
      rules,
    );
    const ft = r.findings.find((f) => f.rule === 'FLIGHT_TIME');
    expect(ft?.limitMinutes).toBe(8 * 60);
    expect(ft?.verdict).toBe('ILLEGAL');
  });
});

describe('rest', () => {
  it('requires 10 hours of rest before a duty', () => {
    const tired: CrewContext = {
      timeZone: TZ,
      history: [duty('2027-01-14T12:00', '2027-01-14T23:00', 300, 3)],
    };
    const r = checkDuty(duty('2027-01-15T07:00', '2027-01-15T12:00', 120, 1), tired, rules);
    const rest = r.findings.find((f) => f.rule === 'REST');
    expect(rest?.verdict).toBe('ILLEGAL');
    expect(rest?.message).toBe('Rest before this duty would be 8h00m; minimum is 10h00m.');
  });

  it('requires 30 consecutive hours off in the last 168 hours', () => {
    // Seven days of duties with only 12-hour breaks: never 30 hours off.
    const history: Duty[] = [];
    for (let d = 8; d <= 14; d++) {
      const day = String(d).padStart(2, '0');
      history.push(duty(`2027-01-${day}T08:00`, `2027-01-${day}T19:00`, 240, 2));
    }
    const r = checkDuty(
      duty('2027-01-15T08:00', '2027-01-15T12:00', 120, 1),
      { timeZone: TZ, history },
      rules,
    );
    expect(r.findings.find((f) => f.rule === 'WEEKLY_REST')?.verdict).toBe('ILLEGAL');
  });
});

describe('cumulative limits', () => {
  it('caps duty at 60 hours in any 168 hours', () => {
    const history: Duty[] = [];
    for (let d = 9; d <= 13; d++) {
      const day = String(d).padStart(2, '0');
      history.push(duty(`2027-01-${day}T06:00`, `2027-01-${day}T18:00`, 300, 2)); // 12h each
    }
    // Long break on the 14th, then a 4-hour duty: 64h total in 168h.
    const r = checkDuty(
      duty('2027-01-15T08:00', '2027-01-15T12:00', 120, 1),
      { timeZone: TZ, history },
      rules,
    );
    expect(
      r.findings.find((f) => f.rule === 'CUMULATIVE_FDP' && f.limitMinutes === 60 * 60)?.verdict,
    ).toBe('ILLEGAL');
  });
});

describe('results', () => {
  it('lists only problems, worst first', () => {
    const r = checkDuty(duty('2027-01-15T06:30', '2027-01-15T20:10', 420, 4), rested, rules);
    expect(problems(r)[0]?.verdict).toBe('ILLEGAL');
  });

  it('rejects a duty that ends before it starts', () => {
    const r = checkDuty(duty('2027-01-15T10:00', '2027-01-15T09:00', 0, 1), rested, rules);
    expect(r.verdict).toBe('ILLEGAL');
    expect(r.findings[0]?.rule).toBe('INVALID_DUTY');
  });

  it('applies the cabin crew placeholder set', () => {
    const r = checkDuty(
      duty('2027-01-15T06:00', '2027-01-15T21:00', 500, 4),
      rested,
      CABIN_CREW_BASIC,
    );
    expect(r.findings.find((f) => f.rule === 'FDP')?.verdict).toBe('ILLEGAL');
  });
});

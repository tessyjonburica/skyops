import { describe, expect, it } from 'vitest';
import {
  CABIN_CREW_BASIC,
  FAA_PART_117_SIMPLIFIED,
  checkDuty,
  checkRoster,
  dutiesFromLegs,
  problems,
} from './index.js';
import type { CrewContext, Duty, Finding, LegTimes, RuleSet, Verdict } from './index.js';

/*
 * One block per rule. Every rule has a case that passes, one within 60 minutes of the limit
 * (WARNING) and one that breaks it (ILLEGAL), with the exact plain-English reason.
 */

const TZ = 'Africa/Lagos'; // UTC+1 all year
const at = (isoLocal: string): Date => new Date(`${isoLocal}+01:00`);
const pilot = FAA_PART_117_SIMPLIFIED;
const cabin = CABIN_CREW_BASIC;

const duty = (
  report: string,
  release: string,
  flightMinutes: number,
  segments: number,
  extra: Partial<Duty> = {},
): Duty => ({ reportAt: at(report), releaseAt: at(release), flightMinutes, segments, ...extra });

/** A crew member fresh from four days off, so only the rule under test can fail. */
const fresh = (extra: Partial<CrewContext> = {}): CrewContext => ({
  timeZone: TZ,
  history: [duty('2027-01-10T08:00', '2027-01-10T14:00', 180, 2)],
  ...extra,
});

function finding(
  d: Duty,
  rule: Finding['rule'],
  crew: CrewContext = fresh(),
  rules: RuleSet = pilot,
  match: (f: Finding) => boolean = () => true,
): Finding {
  const f = checkDuty(d, crew, rules).findings.find((x) => x.rule === rule && match(x));
  if (!f) throw new Error(`No ${rule} finding`);
  return f;
}

const verdictOf = (...args: Parameters<typeof finding>): Verdict => finding(...args).verdict;

describe('FLIGHT_TIME: max flight time per duty (Table A)', () => {
  it.each<[string, number, Verdict]>([
    ['07:00', 7 * 60, 'LEGAL'],
    ['07:00', 8 * 60 + 30, 'WARNING'],
    ['07:00', 9 * 60 + 10, 'ILLEGAL'],
    ['21:00', 6 * 60, 'LEGAL'],
    ['21:00', 7 * 60 + 15, 'WARNING'],
    ['21:00', 8 * 60 + 5, 'ILLEGAL'],
    ['04:30', 8 * 60 + 5, 'ILLEGAL'],
  ])('report %s with %i min flying is %s', (report, minutes, verdict) => {
    const d = duty(`2027-01-15T${report}`, `2027-01-16T${report}`, minutes, 1);
    // Keep FDP out of the way: only the flight-time finding matters here.
    expect(
      finding(
        { ...d, releaseAt: new Date(d.reportAt.getTime() + (minutes + 60) * 60_000) },
        'FLIGHT_TIME',
      ).verdict,
    ).toBe(verdict);
  });

  it('explains the limit with the local report time', () => {
    const f = finding(duty('2027-01-15T21:00', '2027-01-16T06:30', 8 * 60 + 20, 1), 'FLIGHT_TIME');
    expect(f.message).toBe('Flight time would be 8h20m; limit for a 21:00 report is 8h00m.');
  });

  it('does not apply to standby', () => {
    const r = checkDuty(
      duty('2027-01-15T06:00', '2027-01-15T18:00', 0, 0, { kind: 'STANDBY' }),
      fresh(),
      pilot,
    );
    expect(r.findings.some((f) => f.rule === 'FLIGHT_TIME')).toBe(false);
  });
});

describe('FDP: flight duty period by report time and legs (Table B)', () => {
  it.each<[string, string, number, Verdict, number]>([
    ['07:00', '19:00', 2, 'LEGAL', 14 * 60],
    ['07:00', '20:30', 2, 'WARNING', 14 * 60],
    ['06:30', '20:10', 4, 'ILLEGAL', 12 * 60],
    ['23:00', '08:30', 1, 'WARNING', 10 * 60],
    ['02:00', '11:30', 1, 'ILLEGAL', 9 * 60],
    ['17:30', '05:00', 5, 'ILLEGAL', 10 * 60],
  ])(
    'report %s, release %s, %i legs is %s (limit %i min)',
    (report, release, legs, verdict, limit) => {
      const releaseDay = release < report ? '2027-01-16' : '2027-01-15';
      const f = finding(duty(`2027-01-15T${report}`, `${releaseDay}T${release}`, 60, legs), 'FDP');
      expect(f.limitMinutes).toBe(limit);
      expect(f.verdict).toBe(verdict);
    },
  );

  it('gives the reason in plain words', () => {
    const f = finding(duty('2027-01-15T06:30', '2027-01-15T20:10', 420, 4), 'FDP');
    expect(f.message).toBe('FDP would be 13h40m; limit for a 06:30 report with 4 legs is 12h00m.');
  });

  it('uses local time at the crew base, not UTC', () => {
    // 05:30Z is 06:30 in Lagos: the 06:00 band (13h for 1 leg), not the 05:00 band (12h).
    const d: Duty = {
      reportAt: new Date('2027-01-15T05:30:00Z'),
      releaseAt: new Date('2027-01-15T12:00:00Z'),
      flightMinutes: 120,
      segments: 1,
    };
    expect(finding(d, 'FDP').limitMinutes).toBe(13 * 60);
  });

  it('takes 30 minutes off when not acclimated', () => {
    const f = finding(
      duty('2027-01-15T07:00', '2027-01-15T19:00', 400, 1),
      'FDP',
      fresh({ acclimated: false }),
    );
    expect(f.limitMinutes).toBe(14 * 60 - 30);
    expect(f.message).toContain('(not acclimated)');
  });

  it('counts deadhead as duty but standby is not an FDP', () => {
    const deadhead = checkDuty(
      duty('2027-01-15T07:00', '2027-01-15T22:00', 0, 0, { kind: 'DEADHEAD' }),
      fresh(),
      pilot,
    );
    expect(deadhead.findings.find((f) => f.rule === 'FDP')?.verdict).toBe('ILLEGAL');
    const standby = checkDuty(
      duty('2027-01-15T06:00', '2027-01-15T20:00', 0, 0, { kind: 'STANDBY' }),
      fresh(),
      pilot,
    );
    expect(standby.findings.some((f) => f.rule === 'FDP')).toBe(false);
  });
});

describe('REST: 10 hours before any duty', () => {
  const after = (release: string): CrewContext => ({
    timeZone: TZ,
    history: [duty('2027-01-14T12:00', release, 300, 3)],
  });
  const next = duty('2027-01-15T07:00', '2027-01-15T12:00', 120, 1);

  it.each<[string, Verdict]>([
    ['2027-01-14T19:00', 'LEGAL'], // 12h
    ['2027-01-14T20:30', 'WARNING'], // 10h30m
    ['2027-01-14T23:00', 'ILLEGAL'], // 8h
  ])('released at %s is %s', (release, verdict) => {
    expect(verdictOf(next, 'REST', after(release))).toBe(verdict);
  });

  it('says how short the rest is', () => {
    expect(finding(next, 'REST', after('2027-01-14T23:00')).message).toBe(
      'Rest before this duty would be 8h00m; minimum is 10h00m.',
    );
  });

  it('applies before standby too', () => {
    const standby = duty('2027-01-15T06:00', '2027-01-15T18:00', 0, 0, { kind: 'STANDBY' });
    expect(verdictOf(standby, 'REST', after('2027-01-14T23:00'))).toBe('ILLEGAL');
  });
});

describe('WEEKLY_REST: 30 consecutive hours off in any 168 hours', () => {
  /** Duties every day from the 9th with `gapHours` off before the test duty on the 15th. */
  function week(lastRelease: string): CrewContext {
    const history: Duty[] = [];
    for (let d = 8; d <= 13; d++) {
      const day = String(d).padStart(2, '0');
      history.push(duty(`2027-01-${day}T08:00`, `2027-01-${day}T19:00`, 240, 2));
    }
    history.push(duty('2027-01-14T08:00', lastRelease, 240, 2));
    return { timeZone: TZ, history };
  }

  it('passes with a long break in the window', () => {
    const r = checkDuty(
      duty('2027-01-15T08:00', '2027-01-15T12:00', 120, 1),
      { timeZone: TZ, history: [duty('2027-01-12T08:00', '2027-01-12T18:00', 240, 2)] },
      pilot,
    );
    expect(r.findings.find((f) => f.rule === 'WEEKLY_REST')?.verdict).toBe('LEGAL');
  });

  it('warns when the longest break is only just 30 hours', () => {
    // Off from 13th 19:00 to the 15th 01:30: 30h30m.
    const history = week('2027-01-14T19:00').history.filter(
      (d) => d.reportAt.getTime() !== at('2027-01-14T08:00').getTime(),
    );
    const r = checkDuty(
      duty('2027-01-15T01:30', '2027-01-15T06:00', 120, 1),
      { timeZone: TZ, history },
      pilot,
    );
    expect(r.findings.find((f) => f.rule === 'WEEKLY_REST')?.verdict).toBe('WARNING');
  });

  it('fails after seven days with only overnight breaks', () => {
    const f = finding(
      duty('2027-01-15T08:00', '2027-01-15T12:00', 120, 1),
      'WEEKLY_REST',
      week('2027-01-14T19:00'),
    );
    expect(f.verdict).toBe('ILLEGAL');
    expect(f.message).toBe(
      'Longest time off in the last 168h would be 13h00m; at least 30h00m is required.',
    );
  });
});

describe('CUMULATIVE_FDP: 60h in 168h and 190h in 672h', () => {
  /** `days` consecutive duties of `hours` each, ending the day before the 15th. */
  function stack(days: number, hours: number, gapDaysEvery = 0): CrewContext {
    const history: Duty[] = [];
    for (let i = days; i >= 1; i--) {
      if (gapDaysEvery && i % gapDaysEvery === 0) continue;
      const report = new Date(at('2027-01-15T06:00').getTime() - i * 86_400_000);
      history.push({
        reportAt: report,
        releaseAt: new Date(report.getTime() + hours * 3_600_000),
        flightMinutes: 60,
        segments: 2,
      });
    }
    return { timeZone: TZ, history };
  }
  const short = duty('2027-01-15T08:00', '2027-01-15T12:00', 60, 1);
  const in168 = (f: Finding) => f.limitMinutes === 60 * 60;
  const in672 = (f: Finding) => f.limitMinutes === 190 * 60;

  it('passes at 52h of 60h', () => {
    // 4h + 6 × 8h
    expect(verdictOf(short, 'CUMULATIVE_FDP', stack(6, 8), pilot, in168)).toBe('LEGAL');
  });

  it('warns at 59h30m of 60h', () => {
    // 4h + 5 × 11h06m = 59h30m
    const v = verdictOf(short, 'CUMULATIVE_FDP', stack(5, 11.1), pilot, in168);
    expect(v).toBe('WARNING');
  });

  it('fails at 64h of 60h with the numbers', () => {
    const f = finding(short, 'CUMULATIVE_FDP', stack(5, 12), pilot, in168);
    expect(f.verdict).toBe('ILLEGAL');
    expect(f.message).toBe('FDP in the last 168h would total 64h00m; limit is 60h00m.');
  });

  it('caps 672 hours at 190h', () => {
    // 21 duties of 9h in 28 days (every fourth day off): 189h + 4h = 193h.
    const f = finding(short, 'CUMULATIVE_FDP', stack(27, 9, 4), pilot, in672);
    expect(f.verdict).toBe('ILLEGAL');
  });

  it('does not count standby', () => {
    const history = stack(5, 12).history.map((d) => ({ ...d, kind: 'STANDBY' as const }));
    expect(verdictOf(short, 'CUMULATIVE_FDP', { timeZone: TZ, history }, pilot, in168)).toBe(
      'LEGAL',
    );
  });
});

describe('CUMULATIVE_FLIGHT_TIME: 100h in 672h and 1,000h in 365 days', () => {
  function flown(totalHours: number, overDays: number): CrewContext {
    const history: Duty[] = [];
    const per = (totalHours * 60) / overDays;
    for (let i = 1; i <= overDays; i++) {
      const report = new Date(at('2027-01-15T07:00').getTime() - i * 86_400_000);
      history.push({
        reportAt: report,
        releaseAt: new Date(report.getTime() + 2 * 3_600_000),
        flightMinutes: per,
        segments: 1,
      });
    }
    return { timeZone: TZ, history };
  }
  const leg = duty('2027-01-15T08:00', '2027-01-15T11:00', 120, 1);
  const in672 = (f: Finding) => f.limitMinutes === 100 * 60;
  const inYear = (f: Finding) => f.limitMinutes === 1000 * 60;

  it.each<[number, Verdict]>([
    [90, 'LEGAL'], // 92h
    [97.5, 'WARNING'], // 99h30m
    [99, 'ILLEGAL'], // 101h
  ])('%ih in the last 27 days plus 2h is %s', (hours, verdict) => {
    expect(verdictOf(leg, 'CUMULATIVE_FLIGHT_TIME', flown(hours, 27), pilot, in672)).toBe(verdict);
  });

  it('names the 28-day window', () => {
    const f = finding(leg, 'CUMULATIVE_FLIGHT_TIME', flown(99, 27), pilot, in672);
    expect(f.message).toBe(
      'Flight time in the last 28 days would total 101h00m; limit is 100h00m.',
    );
  });

  it('caps a year at 1,000h', () => {
    expect(verdictOf(leg, 'CUMULATIVE_FLIGHT_TIME', flown(999, 360), pilot, inYear)).toBe(
      'ILLEGAL',
    );
    expect(verdictOf(leg, 'CUMULATIVE_FLIGHT_TIME', flown(900, 360), pilot, inYear)).toBe('LEGAL');
  });
});

describe('QUALIFICATION: type rating for every aircraft flown', () => {
  const profile = { qualifications: ['B738', 'B735'], licenceExpiry: new Date('2028-01-01') };
  const on = (...types: string[]) =>
    duty('2027-01-15T07:00', '2027-01-15T12:00', 120, 1, { aircraftTypes: types });

  it('passes on a held type', () => {
    expect(verdictOf(on('B738'), 'QUALIFICATION', fresh({ profile }))).toBe('LEGAL');
  });

  it('fails on a type not held, and says what is held', () => {
    const f = finding(on('B772'), 'QUALIFICATION', fresh({ profile }));
    expect(f.verdict).toBe('ILLEGAL');
    expect(f.message).toBe('Not qualified on B772; holds B738, B735.');
  });

  it('needs no rating to ride along as deadhead', () => {
    const r = checkDuty(
      { ...on('B772'), kind: 'DEADHEAD', segments: 0, flightMinutes: 0 },
      fresh({ profile }),
      pilot,
    );
    expect(r.findings.some((f) => f.rule === 'QUALIFICATION')).toBe(false);
  });
});

describe('LICENCE: licence or medical valid through the duty', () => {
  const d = duty('2027-01-15T20:00', '2027-01-16T02:00', 240, 1);
  const withExpiry = (date: string) =>
    fresh({ profile: { qualifications: [], licenceExpiry: new Date(`${date}T00:00:00Z`) } });

  it.each<[string, Verdict]>([
    ['2027-03-01', 'LEGAL'],
    ['2027-01-20', 'WARNING'], // 4 days after
    ['2027-01-16', 'WARNING'], // valid through the last day
    ['2027-01-15', 'ILLEGAL'], // runs out mid-duty
  ])('expiry %s is %s', (expiry, verdict) => {
    expect(verdictOf(d, 'LICENCE', withExpiry(expiry))).toBe(verdict);
  });

  it('explains an expired licence', () => {
    expect(finding(d, 'LICENCE', withExpiry('2027-01-15')).message).toBe(
      'Licence or medical expired on 2027-01-15, before this duty ends on 2027-01-16.',
    );
  });
});

describe('OVERLAP and DAY_OFF', () => {
  it('refuses two duties at once', () => {
    const f = finding(
      duty('2027-01-15T10:00', '2027-01-15T14:00', 60, 1),
      'OVERLAP',
      fresh({
        history: [duty('2027-01-15T06:00', '2027-01-15T12:00', 120, 2, { label: 'SKO100–101' })],
      }),
    );
    expect(f.verdict).toBe('ILLEGAL');
    expect(f.message).toBe('Overlaps SKO100–101 (15 Jan 06:00–12:00).');
  });

  it('refuses a duty on a rostered day off', () => {
    const f = finding(
      duty('2027-01-15T07:00', '2027-01-15T12:00', 60, 1),
      'DAY_OFF',
      fresh({
        blocked: [
          { startAt: at('2027-01-15T00:00'), endAt: at('2027-01-16T00:00'), label: 'day off' },
        ],
      }),
    );
    expect(f.verdict).toBe('ILLEGAL');
    expect(f.message).toBe('Falls on a rostered day off (15 Jan 00:00–00:00).');
  });
});

describe('cabin crew rule set (placeholder)', () => {
  it.each<[string, Verdict]>([
    ['18:00', 'LEGAL'], // 12h
    ['19:30', 'WARNING'], // 13h30m
    ['21:00', 'ILLEGAL'], // 15h
  ])('a 06:00 report released at %s is %s', (release, verdict) => {
    expect(
      verdictOf(duty('2027-01-15T06:00', `2027-01-15T${release}`, 500, 4), 'FDP', fresh(), cabin),
    ).toBe(verdict);
  });

  it('speaks of duty, not FDP, and has no flight-time limits', () => {
    const r = checkDuty(duty('2027-01-15T06:00', '2027-01-15T21:00', 500, 4), fresh(), cabin);
    expect(r.findings.find((f) => f.rule === 'FDP')?.message).toBe(
      'Duty would be 15h00m; limit is 14h00m.',
    );
    expect(r.findings.some((f) => f.rule.includes('FLIGHT_TIME'))).toBe(false);
  });

  it('still needs 10 hours of rest', () => {
    const crew = { timeZone: TZ, history: [duty('2027-01-14T14:00', '2027-01-14T23:30', 300, 3)] };
    expect(
      verdictOf(duty('2027-01-15T07:00', '2027-01-15T12:00', 60, 1), 'REST', crew, cabin),
    ).toBe('ILLEGAL');
  });
});

describe('dutiesFromLegs: from flight legs to duty periods', () => {
  const leg = (
    flightNo: string,
    std: string,
    sta: string,
    extra: Partial<LegTimes> = {},
  ): LegTimes => ({
    flightNo,
    aircraftType: 'B738',
    std: at(std),
    sta: at(sta),
    ...extra,
  });

  const dayTrip = [
    leg('SKO100', '2027-01-15T07:00', '2027-01-15T08:15'),
    leg('SKO101', '2027-01-15T09:15', '2027-01-15T10:30'),
  ];

  it('reports 60 minutes before and releases 30 minutes after', () => {
    const [d] = dutiesFromLegs(dayTrip);
    expect(d?.reportAt).toEqual(at('2027-01-15T06:00'));
    expect(d?.releaseAt).toEqual(at('2027-01-15T11:00'));
    expect(d?.flightMinutes).toBe(150);
    expect(d?.segments).toBe(2);
    expect(d?.label).toBe('SKO100–SKO101');
    expect(d?.aircraftTypes).toEqual(['B738']);
  });

  it('splits a pairing at a layover', () => {
    const duties = dutiesFromLegs([
      leg('SKO150', '2027-01-15T23:15', '2027-01-16T07:15', { aircraftType: 'B772' }),
      leg('SKO151', '2027-01-17T23:30', '2027-01-18T07:30', { aircraftType: 'B772' }),
    ]);
    expect(duties).toHaveLength(2);
  });

  it('extends the duty when a flight is delayed', () => {
    const [before] = dutiesFromLegs(dayTrip);
    const [after] = dutiesFromLegs([
      dayTrip[0] as LegTimes,
      { ...(dayTrip[1] as LegTimes), etd: at('2027-01-15T12:15') },
    ]);
    // Report stays at 06:00; release moves three hours later (no new ETA: arrival slips too).
    expect(after?.reportAt).toEqual(before?.reportAt);
    expect(after?.releaseAt).toEqual(at('2027-01-15T14:00'));
  });

  it('prefers actual times over estimates', () => {
    const [d] = dutiesFromLegs([
      leg('SKO100', '2027-01-15T07:00', '2027-01-15T08:15', {
        etd: at('2027-01-15T08:00'),
        atd: at('2027-01-15T07:40'),
        ata: at('2027-01-15T08:50'),
      }),
    ]);
    expect(d?.releaseAt).toEqual(at('2027-01-15T09:20'));
    expect(d?.flightMinutes).toBe(70);
  });

  it('turns a legal four-leg day illegal with a long delay', () => {
    const day = [
      leg('SKO100', '2027-01-15T06:30', '2027-01-15T07:45'),
      leg('SKO101', '2027-01-15T08:45', '2027-01-15T10:00'),
      leg('SKO102', '2027-01-15T11:00', '2027-01-15T12:15'),
      leg('SKO103', '2027-01-15T13:30', '2027-01-15T14:45'),
    ];
    const [onTime] = dutiesFromLegs(day);
    expect(checkDuty(onTime as Duty, fresh(), pilot).verdict).toBe('LEGAL');

    const late = day.map((l, i) =>
      i === 3 ? { ...l, etd: at('2027-01-15T18:00'), eta: at('2027-01-15T19:15') } : l,
    );
    const [delayed] = dutiesFromLegs(late);
    const r = checkDuty(delayed as Duty, fresh(), pilot);
    expect(r.verdict).toBe('ILLEGAL');
    // Report 05:30 (05:00 band, 4 legs = 12h), release 19:45 = 14h15m.
    expect(problems(r)[0]?.message).toBe(
      'FDP would be 14h15m; limit for a 05:30 report with 4 legs is 12h00m.',
    );
  });
});

describe('checkRoster: a whole roster at once', () => {
  const profile = { qualifications: ['B738'], licenceExpiry: new Date('2028-01-01') };

  it('judges each duty against the ones before it', () => {
    const r = checkRoster(
      [
        duty('2027-01-16T07:00', '2027-01-16T12:00', 120, 1, { id: 'b', aircraftTypes: ['B738'] }),
        duty('2027-01-15T12:00', '2027-01-15T23:00', 300, 3, { id: 'a', aircraftTypes: ['B738'] }),
      ],
      fresh({ profile }),
      pilot,
    );
    expect(r.duties.map((d) => d.dutyId)).toEqual(['a', 'b']);
    expect(r.duties[0]?.verdict).toBe('LEGAL');
    // Only 8h between the two: the later duty is the illegal one.
    expect(r.duties[1]?.verdict).toBe('ILLEGAL');
    expect(problems(r.duties[1]!)[0]?.rule).toBe('REST');
    expect(r.verdict).toBe('ILLEGAL');
  });

  it('is LEGAL for an easy week', () => {
    const duties = [15, 16, 17].map((d) =>
      duty(`2027-01-${d}T07:00`, `2027-01-${d}T15:00`, 240, 2, { aircraftTypes: ['B738'] }),
    );
    expect(checkRoster(duties, fresh({ profile }), pilot).verdict).toBe('LEGAL');
  });
});

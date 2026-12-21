import { dueSteps, type LifecycleLeg } from './lifecycle.js';

const t = (hhmm: string) => new Date(`2027-01-15T${hhmm}:00Z`);
const leg = (over: Partial<LifecycleLeg> = {}): LifecycleLeg => ({
  status: 'SCHEDULED',
  std: t('08:00'),
  sta: t('09:15'),
  etd: null,
  eta: null,
  atd: null,
  ...over,
});
const steps = (l: LifecycleLeg, now: string) =>
  dueSteps(l, t(now)).map((s) => `${s.to}@${s.at.toISOString().slice(11, 16)}`);

describe('dueSteps', () => {
  it('nothing before boarding opens', () => {
    expect(steps(leg(), '07:19')).toEqual([]);
  });

  it('opens boarding 40 minutes before departure', () => {
    expect(steps(leg(), '07:20')).toEqual(['BOARDING@07:20']);
  });

  it('catches up every step after a jump, stamping the times they happened', () => {
    expect(steps(leg(), '10:00')).toEqual([
      'BOARDING@07:20',
      'DEPARTED@08:00',
      'AIRBORNE@08:10',
      'LANDED@09:10',
      'ARRIVED@09:15',
    ]);
  });

  it('follows estimates for a delayed flight', () => {
    expect(
      steps(
        leg({ status: 'DELAYED', etd: t('09:00'), eta: t('10:15') }),
        '08:30',
      ),
    ).toEqual(['BOARDING@08:20']);
  });

  it('continues from the current status', () => {
    expect(
      steps(leg({ status: 'DEPARTED', atd: t('08:05') }), '08:20'),
    ).toEqual(['AIRBORNE@08:15']);
  });

  it('arrival follows actual off-block plus block time', () => {
    expect(
      steps(leg({ status: 'AIRBORNE', atd: t('08:30') }), '09:39'),
    ).toEqual([]);
    expect(
      steps(leg({ status: 'AIRBORNE', atd: t('08:30') }), '09:45'),
    ).toEqual(['LANDED@09:40', 'ARRIVED@09:45']);
  });

  it('never moves cancelled or arrived flights', () => {
    expect(steps(leg({ status: 'CANCELLED' }), '12:00')).toEqual([]);
    expect(steps(leg({ status: 'ARRIVED' }), '12:00')).toEqual([]);
  });

  it('a diverted flight lands and arrives', () => {
    expect(
      steps(leg({ status: 'DIVERTED', atd: t('08:00') }), '10:00'),
    ).toEqual(['LANDED@09:10', 'ARRIVED@09:15']);
  });
});

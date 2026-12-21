import {
  bearing,
  detectArrivalDelay,
  distanceKm,
  mapPositions,
  matchLeg,
  simulatedPosition,
  type MapLeg,
} from './positions.js';

const LOS = { lat: 6.5774, lon: 3.3212 };
const ABV = { lat: 9.0068, lon: 7.2632 };
const t = (hhmm: string) => new Date(`2027-01-15T${hhmm}:00Z`);

const leg = (over: Partial<MapLeg> = {}): MapLeg => ({
  id: 'leg-1',
  flightNo: 'SKO100',
  tail: '5N-SKC',
  status: 'AIRBORNE',
  origin: LOS,
  destination: ABV,
  std: t('06:00'),
  sta: t('07:15'),
  etd: null,
  eta: null,
  atd: t('06:00'),
  ...over,
});

describe('geometry', () => {
  it('LOS to ABV is about 510 km, heading north-east', () => {
    expect(distanceKm(LOS, ABV)).toBeGreaterThan(500);
    expect(distanceKm(LOS, ABV)).toBeLessThan(520);
    expect(bearing(LOS, ABV)).toBeGreaterThan(50);
    expect(bearing(LOS, ABV)).toBeLessThan(60);
  });
});

describe('simulatedPosition', () => {
  it('is halfway along at half the block time, at cruise', () => {
    const p = simulatedPosition(leg(), t('06:37'));
    expect(p?.source).toBe('simulated');
    expect(distanceKm(LOS, { lat: p?.lat ?? 0, lon: p?.lon ?? 0 })).toBeCloseTo(
      distanceKm(LOS, ABV) / 2,
      -1,
    );
    expect(p?.altitudeM).toBe(11_000);
    expect(p?.legId).toBe('leg-1');
  });

  it('only shows flights that are in the air', () => {
    expect(
      simulatedPosition(leg({ status: 'SCHEDULED', atd: null }), t('06:30')),
    ).toBeNull();
    expect(
      simulatedPosition(leg({ status: 'ARRIVED' }), t('06:30')),
    ).toBeNull();
  });
});

describe('matchLeg', () => {
  it('matches SkyOps and mirrored-carrier callsigns by flight number', () => {
    expect(matchLeg('SKO100', [leg()])?.id).toBe('leg-1');
    expect(matchLeg('APK100 ', [leg()])?.id).toBe('leg-1');
    expect(matchLeg('APK0100', [leg()])?.id).toBe('leg-1');
    expect(matchLeg('KQA100', [leg()])).toBeNull();
    expect(matchLeg('SKO100', [leg({ status: 'SCHEDULED' })])).toBeNull();
  });
});

describe('mapPositions', () => {
  it('uses the real position when matched and simulates the rest', () => {
    const real = [
      {
        icao24: 'abc123',
        callsign: 'SKO100',
        lat: 7,
        lon: 4,
        altitudeM: 9000,
        speedMs: 200,
        heading: 50,
        onGround: false,
        observedAt: t('06:30'),
      },
    ];
    const other = leg({ id: 'leg-2', flightNo: 'SKO110', tail: '5N-SKD' });
    const out = mapPositions(real, 'replay', [leg(), other], t('06:30'));
    expect(out.map((p) => [p.source, p.flightNo])).toEqual([
      ['replay', 'SKO100'],
      ['simulated', 'SKO110'],
    ]);
  });
});

describe('detectArrivalDelay', () => {
  it('detects a late arrival from a slow aircraft far from destination', () => {
    // At 07:00 still near Lagos at 150 m/s: ~500 km to go ≈ 56 min + 8 → ~08:04, vs 07:15.
    const eta = detectArrivalDelay(
      leg(),
      { ...LOS, speedMs: 150, onGround: false },
      t('07:00'),
    );
    expect(eta).not.toBeNull();
    expect(eta!.getTime()).toBeGreaterThan(t('07:55').getTime());
  });

  it('ignores small differences, the ground, and flights not airborne', () => {
    const near = { lat: 8.9, lon: 7.1, speedMs: 200, onGround: false };
    expect(detectArrivalDelay(leg(), near, t('07:00'))).toBeNull();
    expect(
      detectArrivalDelay(
        leg(),
        { ...LOS, speedMs: 150, onGround: true },
        t('07:00'),
      ),
    ).toBeNull();
    expect(
      detectArrivalDelay(
        leg({ status: 'DEPARTED' }),
        { ...LOS, speedMs: 150, onGround: false },
        t('07:00'),
      ),
    ).toBeNull();
  });
});

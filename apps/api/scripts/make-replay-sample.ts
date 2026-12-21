/**
 * Writes replay/lagos-sample.json: a SYNTHETIC replay (not real traffic) so replay mode works
 * before anyone has recorded OpenSky. Deterministic: twelve made-up aircraft cross the Lagos box
 * or fly approaches and departures at LOS, sampled every 10 seconds for 30 minutes.
 * Replace it with a real recording: `pnpm --filter api opensky:record`.
 *
 * Run: pnpm --filter api exec tsx scripts/make-replay-sample.ts
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  bearing,
  distanceKm,
  interpolate,
  type Point,
} from '../src/modules/ops/feed/positions.js';
import type { ReplayFile, ReplayRow } from '../src/modules/ops/feed/replay.js';

const LOS: Point = { lat: 6.5774, lon: 3.3212 };
const INTERVAL = 10;
const STEPS = 180;

/** [made-up hex id, callsign prefix, from, to, cruise m, speed m/s, start offset 0–1] */
const tracks: Array<[string, string, Point, Point, number, number, number]> = [
  ['a1b001', 'TST101', { lat: 8.5, lon: 5.2 }, LOS, 9000, 210, 0.1],
  ['a1b002', 'TST202', LOS, { lat: 8.5, lon: 2.1 }, 10000, 220, 0.0],
  [
    'a1b003',
    'TST303',
    { lat: 5.5, lon: 2.0 },
    { lat: 8.5, lon: 5.5 },
    11300,
    235,
    0.35,
  ],
  ['a1b004', 'TST404', { lat: 5.6, lon: 5.5 }, LOS, 7000, 190, 0.2],
  ['a1b005', 'TST505', LOS, { lat: 5.5, lon: 4.6 }, 9500, 215, 0.5],
  ['a1b006', 'TST606', { lat: 8.4, lon: 3.3 }, LOS, 8000, 200, 0.6],
  [
    'a1b007',
    'TST707',
    { lat: 6.0, lon: 2.0 },
    { lat: 8.2, lon: 5.5 },
    11900,
    240,
    0.05,
  ],
  ['a1b008', 'TST808', LOS, { lat: 8.5, lon: 4.0 }, 10500, 225, 0.75],
  ['a1b009', 'TST909', { lat: 7.5, lon: 5.5 }, LOS, 8500, 205, 0.4],
  [
    'a1b010',
    'TST110',
    { lat: 5.5, lon: 3.0 },
    { lat: 8.5, lon: 3.6 },
    12100,
    245,
    0.15,
  ],
  ['a1b011', 'TST211', LOS, { lat: 6.2, lon: 2.0 }, 6000, 180, 0.65],
  ['a1b012', 'TST312', { lat: 8.5, lon: 2.6 }, LOS, 9000, 210, 0.85],
];

const snapshots: ReplayFile['snapshots'] = [];
for (let step = 0; step < STEPS; step++) {
  const positions: ReplayRow[] = [];
  for (const [icao24, callsign, from, to, cruise, speed, offset] of tracks) {
    const km = distanceKm(from, to);
    const durationS = (km * 1000) / speed;
    // Each track loops through the 30 minutes, starting part-way along.
    const f = ((step * INTERVAL) / durationS + offset) % 1;
    const p = interpolate(from, to, f);
    const ahead = interpolate(from, to, Math.min(1, f + 0.01));
    const arriving = to === LOS;
    const departing = from === LOS;
    const alt = arriving
      ? Math.round(cruise * Math.min(1, (1 - f) * 2.5))
      : departing
        ? Math.round(cruise * Math.min(1, f * 2.5))
        : cruise;
    positions.push([
      icao24,
      callsign,
      Math.round(p.lat * 1e4) / 1e4,
      Math.round(p.lon * 1e4) / 1e4,
      alt,
      speed,
      Math.round(bearing(p, ahead)),
      false,
    ]);
  }
  snapshots.push({ positions });
}

const file: ReplayFile = {
  source: 'synthetic',
  recordedAt: '2027-01-15T12:00:00.000Z',
  bbox: '5.5,2.0,8.5,5.5',
  intervalSeconds: INTERVAL,
  snapshots,
};
const out = resolve(import.meta.dirname, '../replay/lagos-sample.json');
writeFileSync(out, JSON.stringify(file) + '\n');
console.log(`Wrote ${STEPS} synthetic snapshots to ${out}`);

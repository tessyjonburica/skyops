/**
 * Records real OpenSky traffic around Lagos into a replay file, for replay mode.
 * Uses OPENSKY_CLIENT_ID / OPENSKY_CLIENT_SECRET and OPENSKY_BBOX from apps/api/.env
 * (anonymous if no credentials: 400 credits a day, one per poll).
 *
 * Run: pnpm --filter api opensky:record [minutes=20] [out=replay/lagos-recorded.json]
 * Then set OPENSKY_REPLAY_FILE to the new file (or replace replay/lagos-sample.json).
 */
import 'dotenv/config';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnv } from '../src/config/env.js';
import {
  OpenSkyClient,
  parseBbox,
} from '../src/modules/ops/feed/opensky-client.js';
import type { ReplayFile } from '../src/modules/ops/feed/replay.js';

const INTERVAL_S = 10;
const minutes = Number(process.argv[2] ?? '20');
const out = resolve(
  process.cwd(),
  process.argv[3] ?? 'replay/lagos-recorded.json',
);

const env = loadEnv();
const client = new OpenSkyClient(
  env.OPENSKY_CLIENT_ID && env.OPENSKY_CLIENT_SECRET
    ? {
        clientId: env.OPENSKY_CLIENT_ID,
        clientSecret: env.OPENSKY_CLIENT_SECRET,
      }
    : null,
);
const box = parseBbox(env.OPENSKY_BBOX);
const snapshots: ReplayFile['snapshots'] = [];
const polls = Math.max(1, Math.round((minutes * 60) / INTERVAL_S));

for (let i = 0; i < polls; i++) {
  try {
    const r = await client.states(box);
    snapshots.push({
      positions: r.positions.map((p) => [
        p.icao24,
        p.callsign,
        p.lat,
        p.lon,
        p.altitudeM,
        p.speedMs,
        p.heading,
        p.onGround,
      ]),
    });
    console.log(
      `${i + 1}/${polls}: ${r.positions.length} aircraft, credits left ${r.creditsRemaining ?? '?'}`,
    );
  } catch (error) {
    console.error(
      `${i + 1}/${polls}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  await new Promise((r) => setTimeout(r, INTERVAL_S * 1000));
}

if (snapshots.length === 0) {
  console.error('Nothing recorded.');
  process.exit(1);
}
const file: ReplayFile = {
  source: 'opensky',
  // Wall time is right here: this records when the real traffic was captured.
  recordedAt: new Date().toISOString(),
  bbox: env.OPENSKY_BBOX,
  intervalSeconds: INTERVAL_S,
  snapshots,
};
writeFileSync(out, JSON.stringify(file) + '\n');
console.log(`Wrote ${snapshots.length} snapshots to ${out}`);

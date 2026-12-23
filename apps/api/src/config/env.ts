import 'dotenv/config';
import { z } from 'zod';

const AWAKE_HOURS = /^([01]\d|2[0-3]):[0-5]\d-(([01]\d|2[0-3]):[0-5]\d|24:00)$/;

/** Every environment variable the API reads, validated once at startup. Bad config fails fast. */
const EnvSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: z.coerce.number().int().positive().default(3001),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),

  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL is required (Neon pooled connection string)'),

  JWT_ACCESS_SECRET: z.string().min(8).default('dev-access-secret-change-me'),
  JWT_REFRESH_SECRET: z.string().min(8).default('dev-refresh-secret-change-me'),

  /** Background jobs (flight-leg generation). Off in tests so nothing touches a database. */
  JOBS: z.enum(['on', 'off']).default('on'),

  /** Nightly reset of the shared demo to the seed (03:00 Lagos time). Needs JOBS=on. */
  DEMO_RESET: z.enum(['nightly', 'off']).default('nightly'),

  /**
   * Hub-local hours in which the API visits its own public address so the free host doesn't put
   * it to sleep ("07:00-23:00"), or "off". Only where Render sets RENDER_EXTERNAL_URL.
   */
  KEEP_AWAKE: z
    .union([z.literal('off'), z.string().regex(AWAKE_HOURS)])
    .default('07:00-23:00')
    .refine((v) => v === 'off' || v.slice(0, 5) < v.slice(6), {
      message: 'must end later in the day than it starts',
    }),
  RENDER_EXTERNAL_URL: z.string().default(''),

  CLOCK_MODE: z.enum(['live', 'sim']).default('live'),
  SIM_START: z.iso.datetime().default('2027-01-15T05:00:00Z'),
  SIM_SPEED: z.coerce.number().positive().default(1),

  OPENSKY_CLIENT_ID: z.string().default(''),
  OPENSKY_CLIENT_SECRET: z.string().default(''),
  OPENSKY_BBOX: z.string().default('5.5,2.0,8.5,5.5'),
  /** Seconds between OpenSky polls while someone watches the ops centre (spec: 10–15). */
  OPENSKY_POLL_SECONDS: z.coerce.number().int().min(5).max(300).default(15),
  /** What the ops map starts on: OpenSky (falls back to replay on errors) or recorded replay. */
  OPS_FEED: z.enum(['live', 'replay']).default('live'),
  /** Replay file; defaults to the bundled synthetic sample (replay/lagos-sample.json). */
  OPENSKY_REPLAY_FILE: z.string().default(''),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  if (parsed.data.NODE_ENV === 'production') {
    for (const key of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'] as const) {
      if (parsed.data[key].startsWith('dev-'))
        throw new Error(`${key} must be set in production`);
    }
  }
  return parsed.data;
}

export const ENV = Symbol('ENV');

import { z } from 'zod';

/*
 * OpenSky Network REST client: one bounding-box query of state vectors. OAuth2 client
 * credentials when configured (tokens last 30 minutes), anonymous otherwise. Responses are
 * validated with Zod; credentials never leave the API.
 * Docs: https://openskynetwork.github.io/opensky-api/rest.html
 */

export const OPENSKY_STATES_URL = 'https://opensky-network.org/api/states/all';
export const OPENSKY_TOKEN_URL =
  'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token';

/** A position from OpenSky, before matching. */
export interface RawPosition {
  icao24: string;
  callsign: string | null;
  lat: number;
  lon: number;
  altitudeM: number | null;
  speedMs: number | null;
  heading: number | null;
  onGround: boolean;
  observedAt: Date;
}

export interface Bbox {
  lamin: number;
  lomin: number;
  lamax: number;
  lomax: number;
}

/** "lamin,lomin,lamax,lomax" from the environment. */
export function parseBbox(value: string): Bbox {
  const [lamin, lomin, lamax, lomax] = value.split(',').map(Number);
  const box = z
    .object({
      lamin: z.number().min(-90).max(90),
      lomin: z.number().min(-180).max(180),
      lamax: z.number().min(-90).max(90),
      lomax: z.number().min(-180).max(180),
    })
    .refine((b) => b.lamin < b.lamax && b.lomin < b.lomax, {
      error: 'OPENSKY_BBOX must be lamin,lomin,lamax,lomax with min < max',
    })
    .parse({ lamin, lomin, lamax, lomax });
  return box;
}

/** OpenSky's state vector: a positional array (index order from the API docs). */
const StateVector = z
  .tuple([
    z.string(), // 0 icao24
    z.string().nullable(), // 1 callsign
    z.string(), // 2 origin_country
    z.number().nullable(), // 3 time_position
    z.number(), // 4 last_contact
    z.number().nullable(), // 5 longitude
    z.number().nullable(), // 6 latitude
    z.number().nullable(), // 7 baro_altitude
    z.boolean(), // 8 on_ground
    z.number().nullable(), // 9 velocity
    z.number().nullable(), // 10 true_track
  ])
  .rest(z.unknown());

export const StatesResponse = z.object({
  time: z.number(),
  states: z.array(StateVector).nullable(),
});

/** Parses a states/all body into positions; vectors without a position are dropped. */
export function parseStates(body: unknown): RawPosition[] {
  const parsed = StatesResponse.parse(body);
  const out: RawPosition[] = [];
  for (const s of parsed.states ?? []) {
    const [
      icao24,
      callsign,
      ,
      timePos,
      lastContact,
      lon,
      lat,
      alt,
      onGround,
      speed,
      track,
    ] = s;
    if (lat === null || lon === null) continue;
    out.push({
      icao24: icao24.toLowerCase(),
      callsign: callsign?.trim() || null,
      lat,
      lon,
      altitudeM: alt,
      speedMs: speed,
      heading: track,
      onGround,
      observedAt: new Date((timePos ?? lastContact) * 1000),
    });
  }
  return out;
}

export class OpenSkyRateLimited extends Error {
  constructor(readonly retryAfterSeconds: number) {
    super(`OpenSky rate limit: retry after ${retryAfterSeconds}s`);
  }
}

export interface FetchResult {
  positions: RawPosition[];
  creditsRemaining: number | null;
}

type Fetch = typeof fetch;

export class OpenSkyClient {
  private token: { value: string; expiresAt: number } | null = null;

  constructor(
    private readonly credentials: {
      clientId: string;
      clientSecret: string;
    } | null,
    private readonly fetchFn: Fetch = fetch,
    /** Wall time, for token expiry only (not business time). */
    private readonly wallNow: () => number = Date.now,
  ) {}

  get authenticated(): boolean {
    return this.credentials !== null;
  }

  async states(box: Bbox): Promise<FetchResult> {
    const url = new URL(OPENSKY_STATES_URL);
    for (const [k, v] of Object.entries(box))
      url.searchParams.set(k, String(v));
    const headers: Record<string, string> = { Accept: 'application/json' };
    const token = await this.accessToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await this.fetchFn(url, {
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 401 && token) {
      this.token = null; // Expired early: the next poll fetches a new one.
      throw new Error('OpenSky refused the access token');
    }
    if (res.status === 429) {
      const retry = Number(
        res.headers.get('X-Rate-Limit-Retry-After-Seconds') ?? '60',
      );
      throw new OpenSkyRateLimited(
        Number.isFinite(retry) && retry > 0 ? retry : 60,
      );
    }
    if (!res.ok) throw new Error(`OpenSky answered ${res.status}`);
    const remaining = res.headers.get('X-Rate-Limit-Remaining');
    return {
      positions: parseStates(await res.json()),
      creditsRemaining:
        remaining !== null && remaining !== '' ? Number(remaining) : null,
    };
  }

  private async accessToken(): Promise<string | null> {
    if (!this.credentials) return null;
    if (this.token && this.token.expiresAt > this.wallNow() + 60_000)
      return this.token.value;
    const res = await this.fetchFn(OPENSKY_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: this.credentials.clientId,
        client_secret: this.credentials.clientSecret,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`OpenSky sign-in failed (${res.status})`);
    const body = z
      .object({
        access_token: z.string().min(1),
        expires_in: z.number().positive(),
      })
      .parse(await res.json());
    this.token = {
      value: body.access_token,
      expiresAt: this.wallNow() + body.expires_in * 1000,
    };
    return this.token.value;
  }
}

import {
  OpenSkyClient,
  OpenSkyRateLimited,
  parseBbox,
  parseStates,
} from './opensky-client.js';

const box = { lamin: 5.5, lomin: 2, lamax: 8.5, lomax: 5.5 };
const body = {
  time: 1_800_000_000,
  states: [
    [
      '064abc',
      'APK7120 ',
      'Nigeria',
      1_799_999_990,
      1_799_999_995,
      3.4,
      6.7,
      3000,
      false,
      180,
      45,
      5,
      null,
      3100,
      '1234',
      false,
      0,
    ],
    [
      '064abd',
      null,
      'Nigeria',
      null,
      1_799_999_995,
      null,
      null,
      null,
      true,
      0,
      null,
      null,
      null,
      null,
      null,
      false,
      0,
    ],
  ],
};

const json = (data: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(data), {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });

describe('parseBbox', () => {
  it('reads lamin,lomin,lamax,lomax and refuses a back-to-front box', () => {
    expect(parseBbox('5.5,2.0,8.5,5.5')).toEqual(box);
    expect(() => parseBbox('8.5,2,5.5,5.5')).toThrow();
  });
});

describe('parseStates', () => {
  it('keeps vectors with a position and trims callsigns', () => {
    const [p, ...rest] = parseStates(body);
    expect(rest).toEqual([]);
    expect(p).toMatchObject({
      icao24: '064abc',
      callsign: 'APK7120',
      lat: 6.7,
      lon: 3.4,
      onGround: false,
    });
    expect(p?.observedAt.toISOString()).toBe(
      new Date(1_799_999_990_000).toISOString(),
    );
  });

  it('accepts an empty sky', () => {
    expect(parseStates({ time: 1, states: null })).toEqual([]);
  });

  it('rejects a malformed response', () => {
    expect(() => parseStates({ states: 'nope' })).toThrow();
  });
});

describe('OpenSkyClient', () => {
  it('signs in once with client credentials and reads remaining credits', async () => {
    const fetchFn = vi.fn(async (url: string | URL) =>
      String(url).includes('/token')
        ? json({ access_token: 'tok', expires_in: 1800 })
        : json(body, { headers: { 'X-Rate-Limit-Remaining': '3990' } }),
    );
    const client = new OpenSkyClient(
      { clientId: 'id', clientSecret: 'secret' },
      fetchFn as typeof fetch,
      () => 0,
    );
    const r = await client.states(box);
    await client.states(box);
    expect(r.creditsRemaining).toBe(3990);
    expect(
      fetchFn.mock.calls.filter(([u]) => String(u).includes('/token')),
    ).toHaveLength(1);
    const statesCall = fetchFn.mock.calls.find(([u]) =>
      String(u).includes('states/all'),
    );
    expect(String(statesCall?.[0])).toContain('lamin=5.5');
  });

  it('reports a 429 with the wait OpenSky asks for', async () => {
    const fetchFn = vi.fn(
      async () =>
        new Response('', {
          status: 429,
          headers: { 'X-Rate-Limit-Retry-After-Seconds': '120' },
        }),
    );
    const client = new OpenSkyClient(null, fetchFn as typeof fetch);
    await expect(client.states(box)).rejects.toEqual(
      new OpenSkyRateLimited(120),
    );
  });
});

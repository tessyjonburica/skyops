import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { TokenService } from './../src/modules/platform/index.js';

describe('SkyOps API (e2e, no database needed)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['health', 'ready'] });
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('GET /health reports ok', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body.status).toBe('ok');
  });

  it('GET /api/v1/clock reads the sim clock', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/clock')
      .expect(200);
    expect(res.body.mode).toBe('sim');
    expect(res.body.now.startsWith('2027-01-15T05:00')).toBe(true);
  });

  it('POST /api/v1/legality/check-duty explains an illegal duty', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/legality/check-duty')
      .send({
        proposed: {
          reportAt: '2027-01-15T06:30:00+01:00',
          releaseAt: '2027-01-15T20:10:00+01:00',
          flightMinutes: 420,
          segments: 4,
        },
      })
      .expect(200);
    expect(res.body.verdict).toBe('ILLEGAL');
    expect(res.body.problems[0].message).toContain(
      'limit for a 06:30 report with 4 legs is 12h00m',
    );
  });

  it.each([{ timeZone: 'Mars/Base' }, { ruleSet: 'constructor' }])(
    'rejects an unknown time zone or rule set with 400: %o',
    async (extra) => {
      await request(app.getHttpServer())
        .post('/api/v1/legality/check-duty')
        .send({
          proposed: {
            reportAt: '2027-01-15T06:30:00+01:00',
            releaseAt: '2027-01-15T12:00:00+01:00',
            flightMinutes: 120,
            segments: 2,
          },
          ...extra,
        })
        .expect(400);
    },
  );

  it('rejects a malformed legality request', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/legality/check-duty')
      .send({})
      .expect(400);
  });

  it.each([
    ['get', '/api/v1/roster?from=2027-01-15&to=2027-01-21'],
    ['get', '/api/v1/crew'],
    ['post', '/api/v1/roster/assignments'],
    ['post', '/api/v1/legality/check'],
    ['post', '/api/v1/ops/legs/00000000-0000-4000-8000-000000000000/delay'],
  ] as const)(
    '%s %s needs a signed-in scheduler or controller',
    async (method, path) => {
      await request(app.getHttpServer())[method](path).send({}).expect(401);
    },
  );

  describe('GET /api/v1/flights/search validation (before any database call)', () => {
    it.each([
      ['same origin and destination', 'from=LOS&to=LOS&date=2027-01-16'],
      ['missing date', 'from=LOS&to=ABV'],
      ['impossible date', 'from=LOS&to=ABV&date=2027-02-30'],
      ['bad airport code', 'from=LAGOS&to=ABV&date=2027-01-16'],
      ['too many passengers', 'from=LOS&to=ABV&date=2027-01-16&pax=10'],
      [
        'return before departure',
        'from=LOS&to=ABV&date=2027-01-16&returnDate=2027-01-15',
      ],
    ])('rejects %s with 400', async (_case, qs) => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/flights/search?${qs}`)
        .expect(400);
      expect(res.body.title).toBe('Invalid search');
      expect(res.body.errors.length).toBeGreaterThan(0);
    });

    it('rejects a past date using the injected clock (sim time 2027-01-15)', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/flights/search?from=LOS&to=ABV&date=2027-01-14')
        .expect(400);
      expect(res.body.title).toBe('Departure date is in the past');
    });
  });
  describe('seat map and holds validation (before any database call)', () => {
    const leg = '0b9f3c1e-7a51-4c3e-9d2a-6f1b2c3d4e5f';

    it('rejects a malformed leg id', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/legs/not-a-uuid/seatmap')
        .expect(400);
      expect(res.body.title).toBe('Invalid flight leg id');
    });

    it.each([
      [
        'two infants on one adult',
        { party: { adults: 1, infants: 2 }, seats: ['1A'] },
      ],
      ['too few seats for the party', { party: { adults: 2 }, seats: ['1A'] }],
      [
        'a seat for the lap infant',
        { party: { adults: 1, infants: 1 }, seats: ['1A', '1B'] },
      ],
      ['a bad seat number', { party: { adults: 1 }, seats: ['99Z'] }],
    ])('rejects a hold with %s', async (_case, body) => {
      const res = await request(app.getHttpServer())
        .post(`/api/v1/legs/${leg}/seats/hold`)
        .send(body)
        .expect(400);
      expect(res.body.title).toBe('Invalid seat hold');
    });
  });
  describe('auth and problem details', () => {
    it('refuses clock changes without a token, as problem+json', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/clock')
        .send({ speed: 10 })
        .expect(401);
      expect(res.headers['content-type']).toContain('application/problem+json');
      expect(res.body).toMatchObject({
        type: 'about:blank',
        status: 401,
        title: 'Sign in required',
      });
    });

    it('refuses a forged token', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.bad')
        .expect(401);
    });

    it('refuses a passenger changing the clock (403)', async () => {
      const tokens = app.get(TokenService);
      const token = await tokens.signAccess({
        id: '0b9f3c1e-7a51-4c3e-9d2a-6f1b2c3d4e5f',
        role: 'PASSENGER',
      });
      const res = await request(app.getHttpServer())
        .post('/api/v1/clock')
        .set('Authorization', `Bearer ${token}`)
        .send({ speed: 10 })
        .expect(403);
      expect(res.body.title).toBe('Not allowed');
    });

    it('lets an ops controller run the sim at 60x, jump, and go live', async () => {
      const token = await app.get(TokenService).signAccess({
        id: '0b9f3c1e-7a51-4c3e-9d2a-6f1b2c3d4e5f',
        role: 'OPS_CONTROLLER',
      });
      const post = (body: object) =>
        request(app.getHttpServer())
          .post('/api/v1/clock')
          .set('Authorization', `Bearer ${token}`)
          .send(body);
      expect((await post({ speed: 60 }).expect(200)).body).toMatchObject({
        mode: 'sim',
        speed: 60,
      });
      const jumped = await post({ jumpTo: '2027-01-16T14:35:00+01:00' }).expect(
        200,
      );
      expect(jumped.body.now.startsWith('2027-01-16T13:35')).toBe(true);
      const read = await request(app.getHttpServer())
        .get('/api/v1/clock')
        .expect(200);
      expect(read.body.now.startsWith('2027-01-16T13:3')).toBe(true);
      expect((await post({ mode: 'live' }).expect(200)).body).toMatchObject({
        mode: 'live',
        speed: 1,
      });
      const bad = await post({ speed: 5 }).expect(400);
      expect(bad.body.title).toBe('Invalid clock change');
      await post({ mode: 'live', jumpTo: '2027-01-16T00:00:00Z' }).expect(400);
    });

    it('only an admin can reset the demo', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/admin/demo/reset')
        .expect(401);
      const token = await app.get(TokenService).signAccess({
        id: '0b9f3c1e-7a51-4c3e-9d2a-6f1b2c3d4e5f',
        role: 'OPS_CONTROLLER',
      });
      await request(app.getHttpServer())
        .post('/api/v1/admin/demo/reset')
        .set('Authorization', `Bearer ${token}`)
        .expect(403);
    });

    it('limits sign-in attempts per address, except for the demo accounts', async () => {
      const attempt = (email: string) =>
        request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .send({ email, password: '' });
      for (let i = 0; i < 10; i++) await attempt('a@example.com').expect(400);
      const res = await attempt('a@example.com').expect(429);
      expect(JSON.stringify(res.body)).toContain('Too many sign-in attempts');
      await attempt('ops@demo.skyops.test').expect(400);
    });

    it('validates sign-in before touching the database', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: 'not-an-email', password: '' })
        .expect(400);
      expect(res.body.title).toBe('Invalid sign-in');
    });
  });
  describe('booking validation (before any database call)', () => {
    it('rejects a booking with an infant but no lap', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/bookings')
        .send({
          legIds: ['0b9f3c1e-7a51-4c3e-9d2a-6f1b2c3d4e5f'],
          holdId: '1c8e4d2f-6b40-4a3e-8c1b-5e0a1b2c3d4e',
          contact: { email: 'ada@example.com' },
          passengers: [
            { type: 'ADT', firstName: 'Ada', lastName: 'Obi' },
            { type: 'INF', firstName: 'Zara', lastName: 'Obi' },
          ],
        })
        .expect(400);
      expect(res.body.title).toBe('Invalid booking');
    });

    it('rejects a malformed booking reference', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/bookings/K7XQ1M?lastName=Obi')
        .expect(400);
      expect(res.body.title).toBe('Invalid booking reference');
    });

    it('needs a last name to look a booking up', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/bookings/K7XQ2M')
        .expect(400);
    });
  });
  describe('payment validation (before any database call)', () => {
    const body = {
      lastName: 'Obi',
      card: {
        number: '4242 4242 4242 4242',
        expiry: '12/30',
        holder: 'Ada Obi',
      },
    };

    it('needs an Idempotency-Key header', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/bookings/K7XQ2M/pay')
        .send(body)
        .expect(400);
      expect(res.body.title).toBe('Idempotency-Key header required');
    });

    it('catches a card number typo (Luhn)', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/bookings/K7XQ2M/pay')
        .set('Idempotency-Key', '0b9f3c1e-7a51-4c3e-9d2a-6f1b2c3d4e5f')
        .send({
          ...body,
          card: { ...body.card, number: '4242 4242 4242 4241' },
        })
        .expect(400);
      expect(res.body.detail).toContain('typo');
    });
  });

  describe('check-in validation', () => {
    it('needs the last name', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/bookings/K7XQ2M/checkin')
        .send({})
        .expect(400);
      expect(res.body.title).toBe('Invalid check-in');
    });

    it('rejects a malformed booking reference', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/bookings/K7X/boarding-passes?lastName=Obi')
        .expect(400);
      expect(res.body.title).toBe('Invalid booking reference');
    });
  });

  describe('manage booking', () => {
    it('rate limits lookups per address with a 429 problem', async () => {
      const server = app.getHttpServer();
      // A bad reference is rejected before the database, but still counts. Limits are per route.
      for (let i = 0; i < 30; i++) {
        await request(server)
          .get('/api/v1/bookings/K7X/history?lastName=Obi')
          .expect(400);
      }
      const res = await request(server)
        .get('/api/v1/bookings/K7X/history?lastName=Obi')
        .expect(429);
      expect(res.headers['content-type']).toContain('application/problem+json');
      expect(res.body.title).toContain('Too many booking lookups');
    });

    it('a change needs both flights', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/bookings/K7XQ2M/change')
        .send({ lastName: 'Obi', expectedDueMinor: 0 })
        .expect(400);
      expect(res.body.title).toBe('Invalid change');
    });
  });
});

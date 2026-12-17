import { Test, type TestingModule } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';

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

  it('POST /api/v1/legality/check explains an illegal duty', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/legality/check')
      .send({
        proposed: {
          reportAt: '2027-01-15T06:30:00+01:00',
          releaseAt: '2027-01-15T20:10:00+01:00',
          flightMinutes: 420,
          segments: 4,
        },
      })
      .expect(201);
    expect(res.body.verdict).toBe('ILLEGAL');
    expect(res.body.problems[0].message).toContain(
      'limit for a 06:30 report with 4 legs is 12h00m',
    );
  });

  it('rejects a malformed legality request', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/legality/check')
      .send({})
      .expect(400);
  });
});

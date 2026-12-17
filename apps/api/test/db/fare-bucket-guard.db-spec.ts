import { ensureAirports, testPrisma } from './prisma.js';

/**
 * The migration adds CHECK (sold >= 0 AND sold <= capacity) on fare buckets: the last line of
 * defence against overselling, whatever the application code does.
 */
describe('res_fare_buckets oversell guard (database)', () => {
  const prisma = testPrisma();
  const flightNo = 'SKO9999';
  let legId = '';

  beforeAll(async () => {
    await ensureAirports(prisma, [
      { iata: 'LOS', icao: 'DNMM' },
      { iata: 'ABV', icao: 'DNAA' },
    ]);
    const route = await prisma.route.upsert({
      where: {
        originIata_destinationIata: {
          originIata: 'LOS',
          destinationIata: 'ABV',
        },
      },
      update: {},
      create: { originIata: 'LOS', destinationIata: 'ABV', blockMinutes: 75 },
    });
    await prisma.fareBucket.deleteMany({ where: { leg: { flightNo } } });
    await prisma.flightLeg.deleteMany({ where: { flightNo } });
    const leg = await prisma.flightLeg.create({
      data: {
        flightNo,
        serviceDate: new Date('2027-01-15T00:00:00Z'),
        routeId: route.id,
        std: new Date('2027-01-15T06:00:00Z'),
        sta: new Date('2027-01-15T07:15:00Z'),
      },
    });
    legId = leg.id;
  });

  afterAll(async () => {
    if (legId) {
      await prisma.fareBucket.deleteMany({ where: { legId } });
      await prisma.flightLeg.deleteMany({ where: { id: legId } });
    }
    await prisma.$disconnect();
  });

  it('accepts sold up to capacity', async () => {
    const bucket = await prisma.fareBucket.create({
      data: {
        legId,
        code: 'Y',
        priceMinor: 9_500_000,
        currency: 'NGN',
        capacity: 2,
        sold: 2,
      },
    });
    expect(bucket.sold).toBe(2);
  });

  it('rejects sold above capacity', async () => {
    await expect(
      prisma.fareBucket.create({
        data: {
          legId,
          code: 'M',
          priceMinor: 7_500_000,
          currency: 'NGN',
          capacity: 2,
          sold: 3,
        },
      }),
    ).rejects.toThrow(/sold_within_capacity/);
  });

  it('rejects negative sold', async () => {
    await expect(
      prisma.fareBucket.create({
        data: {
          legId,
          code: 'K',
          priceMinor: 5_500_000,
          currency: 'NGN',
          capacity: 2,
          sold: -1,
        },
      }),
    ).rejects.toThrow(/sold_within_capacity/);
  });
});

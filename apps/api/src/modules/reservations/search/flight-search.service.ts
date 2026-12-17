import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  AIRLINE,
  addDays,
  localDate,
  type Clock,
  type FlightSearchQuery,
  type FlightSearchResult,
  type Journey,
} from '@skyops/domain';
import { CLOCK } from '../../../clock/clock.token.js';
import { PrismaService } from '../../../database/prisma.service.js';
import {
  FlightLegsService,
  LEG_HORIZON_DAYS,
  type LegSummary,
} from '../../schedule/index.js';
import { bucketAvailability } from '../fares/fare-buckets.js';
import { buildItineraries, cheapestFare } from './itineraries.js';

/** Days either side of the searched date in the fare calendar. */
const STRIP_RADIUS = 3;
const HUB_TIME_ZONE = 'Africa/Lagos';

@Injectable()
export class FlightSearchService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(FlightLegsService) private readonly legs: FlightLegsService,
  ) {}

  async search(query: FlightSearchQuery): Promise<FlightSearchResult> {
    const now = this.clock.now();
    // Network dates are hub dates; every SkyOps airport is within an hour of Lagos except DXB,
    // so "today" is judged at the hub (simplification).
    const today = localDate(now, HUB_TIME_ZONE);
    if (query.date < today) {
      throw new BadRequestException({
        status: 400,
        title: 'Departure date is in the past',
        detail: `Pick ${today} or later.`,
        errors: [{ path: ['date'], message: 'Date is in the past' }],
      });
    }
    const outbound = await this.journey(
      query.from,
      query.to,
      query.date,
      query.pax,
      now,
      today,
    );
    const inbound = query.returnDate
      ? await this.journey(
          query.to,
          query.from,
          query.returnDate,
          query.pax,
          now,
          today,
        )
      : null;
    return { pax: query.pax, currency: 'NGN', outbound, inbound };
  }

  /** Itineraries for one direction and date, plus the fare calendar around it. */
  private async journey(
    origin: string,
    destination: string,
    date: string,
    pax: number,
    now: Date,
    today: string,
  ): Promise<Journey> {
    const hub = AIRLINE.hub;
    const viaHub = origin !== hub && destination !== hub;
    const pairs = [
      { origin, destination },
      ...(viaHub
        ? [
            { origin, destination: hub },
            { origin: hub, destination },
          ]
        : []),
    ];
    const fromDate = addDays(date, -STRIP_RADIUS);
    // One extra day so an evening first leg can connect into tomorrow morning's onward flight.
    const toDate = addDays(date, STRIP_RADIUS + 1);
    const legs = await this.legs.find({ pairs, fromDate, toDate });
    const buckets = await bucketAvailability(
      this.prisma,
      legs.map((l: LegSummary) => l.id),
    );

    const forDate = (d: string) =>
      buildItineraries(legs, buckets, {
        origin,
        destination,
        date: d,
        pax,
        hub,
        now,
      });

    const lastBookable = addDays(today, LEG_HORIZON_DAYS - 1);
    const dateStrip = Array.from({ length: STRIP_RADIUS * 2 + 1 }, (_, i) => {
      const d = addDays(date, i - STRIP_RADIUS);
      const open = d >= today && d <= lastBookable;
      return { date: d, cheapestMinor: open ? cheapestFare(forDate(d)) : null };
    });

    return { origin, destination, date, itineraries: forDate(date), dateStrip };
  }
}

import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service.js';
import type { LegSummary } from '../../schedule/index.js';
import { openFareBuckets } from './fare-buckets.js';

/** Reservations' public service for fare inventory. */
@Injectable()
export class FareBucketsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** Opens Y/M/K/Q buckets on any of these legs that have none yet. */
  open(legs: LegSummary[]) {
    return openFareBuckets(this.prisma, legs);
  }
}

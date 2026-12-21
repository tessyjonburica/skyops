import { ConflictException, Inject, Injectable, Logger } from '@nestjs/common';
import { DEMO_ACCOUNTS, type BadDayResult, type Clock } from '@skyops/domain';
import { randomUUID } from 'node:crypto';
import { CLOCK } from '../../clock/clock.token.js';
import { PrismaService } from '../../database/prisma.service.js';
import { CrewRecoveryService, RosterService } from '../crew/index.js';
import { OpsService } from '../ops/index.js';
import { userIdByEmail } from '../platform/index.js';
import { createDemoBookings, type DemoBooking } from '../reservations/index.js';
import { FlightLegsService, type OpsLegRow } from '../schedule/index.js';
import { RecoveryService } from './recovery.service.js';

const HOUR = 3_600_000;
const MIN = 60_000;
const HUB = 'LOS';
const DELAYS = [180, 240, 300, 360];
const CANCEL_CAUSE = 'aircraft technical fault, aircraft on ground';
const delayCause = (airport: string) =>
  `air traffic flow restrictions at ${airport}`;

/**
 * The seeded "bad day" (spec: a cancellation and a crew timeout, for demos). Picks real flights
 * a few hours ahead on the business clock, so it works whatever time the demo is opened:
 *
 * - a LOS departure is cancelled (aircraft on ground) with ticketed passengers on it: a Gold
 *   member, a wheelchair passenger, an unaccompanied minor, a family with a lap infant, and
 *   the demo passenger's own booking;
 * - a flight back to LOS is delayed just long enough that a crew member's next duty becomes
 *   illegal (rest cut short), two passengers miss their connection at LOS, and the delay
 *   knocks on down the aircraft's day (gates follow).
 *
 * Both are raised as one incident, so one recovery plan covers them: one approval recovers it.
 */
@Injectable()
export class BadDayService {
  private readonly logger = new Logger(BadDayService.name);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(OpsService) private readonly ops: OpsService,
    @Inject(FlightLegsService) private readonly legs: FlightLegsService,
    @Inject(RosterService) private readonly roster: RosterService,
    @Inject(CrewRecoveryService) private readonly crew: CrewRecoveryService,
    @Inject(RecoveryService) private readonly recovery: RecoveryService,
  ) {}

  async run(actorId: string | null): Promise<BadDayResult> {
    const now = this.clock.now();
    const ahead = await this.legs.opsLegs({
      stdFrom: new Date(now.getTime() + 3 * HOUR),
      stdTo: new Date(now.getTime() + 16 * HOUR),
      statuses: ['SCHEDULED'],
    });
    const fromHub = ahead.filter((l) => l.origin === HUB && l.tail);
    const toHub = ahead.filter((l) => l.destination === HUB && l.tail);
    const delay = await this.pickDelay(toHub);
    const cancel = this.pickCancel(
      fromHub.filter((l) => l.tail !== delay.leg.tail),
      ahead,
    );
    if (!cancel) {
      throw new ConflictException({
        status: 409,
        title: 'No flight to cancel',
        detail:
          'No suitable departure in the next hours. Move the clock and try again.',
      });
    }

    const bookingsCreated = await this.seedPassengers(cancel, delay, now);
    await this.ops.changeStatus(
      cancel.id,
      { status: 'CANCELLED', cause: CANCEL_CAUSE },
      actorId,
      { raise: false },
    );
    await this.ops.delay(
      delay.leg.id,
      delay.minutes,
      delayCause(delay.leg.origin),
      actorId,
      {
        raise: false,
      },
    );
    const disruptionIds = await this.ops.raise(
      [
        {
          legId: cancel.id,
          type: 'CANCEL',
          cause: CANCEL_CAUSE,
          source: 'MANUAL',
        },
        {
          legId: delay.leg.id,
          type: 'DELAY',
          minutes: delay.minutes,
          cause: delayCause(delay.leg.origin),
          source: 'MANUAL',
        },
      ],
      randomUUID(),
    );
    const planId = disruptionIds[0]
      ? await this.recovery.propose(disruptionIds[0])
      : null;
    this.logger.log(
      `Bad day: ${cancel.flightNo} cancelled, ${delay.leg.flightNo} delayed ${delay.minutes} min, plan ${planId}`,
    );
    return {
      planId,
      disruptionIds,
      cancelled: { legId: cancel.id, flightNo: cancel.flightNo },
      delayed: {
        legId: delay.leg.id,
        flightNo: delay.leg.flightNo,
        minutes: delay.minutes,
      },
      bookingsCreated,
    };
  }

  /**
   * The flight back to the hub (and delay) that times a crew member out: the late release cuts
   * their rest, so their next duty becomes illegal while the delayed pairing itself stays legal,
   * and someone on standby or a day off can legally take that next duty. Falls back to the first
   * crewed flight with a 4-hour delay.
   */
  private async pickDelay(
    legs: OpsLegRow[],
  ): Promise<{ leg: OpsLegRow; minutes: number }> {
    let fallback: { leg: OpsLegRow; minutes: number } | null = null;
    let found: { leg: OpsLegRow; minutes: number } | null = null;
    let checks = 0;
    for (const leg of legs) {
      const crewIds = await this.crew.crewOnLegs([leg.id]);
      if (crewIds.length === 0) continue;
      fallback ??= { leg, minutes: 240 };
      for (const crewId of crewIds) {
        if (checks > 400) return found ?? fallback;
        checks += 1;
        const base = await this.roster.check({ crewId, delays: [] });
        const illegalBefore = new Set(
          base.duties
            .filter((d) => d.verdict === 'ILLEGAL')
            .map((d) => d.assignmentId),
        );
        for (const minutes of DELAYS) {
          checks += 1;
          const what = await this.roster.check({
            crewId,
            delays: [{ legId: leg.id, minutes }],
          });
          const own = what.duties.find((d) =>
            d.legs.some((l) => l.legId === leg.id),
          );
          if (own?.verdict === 'ILLEGAL') break;
          const next = what.duties.find(
            (d) =>
              d.verdict === 'ILLEGAL' &&
              d.type === 'FLIGHT' &&
              d.pairingId &&
              !illegalBefore.has(d.assignmentId),
          );
          if (!next?.pairingId) continue;
          const person = await this.roster.crewOr404(crewId);
          const options = await this.crew.replacements({
            assignmentId: next.assignmentId,
            pairingId: next.pairingId,
            pairingCode: next.pairingCode ?? '',
            legIds: next.legs.map((l) => l.legId),
            crew: {
              crewId,
              name: '',
              staffNo: person.staffNo,
              rank: person.rank,
              base: person.baseIata,
            },
            verdict: 'ILLEGAL',
            reason: '',
          });
          if (options.length === 0) continue;
          // Best of all: the delay also breaks a connection at the hub.
          if (await this.onwardFor(leg, minutes)) return { leg, minutes };
          found ??= { leg, minutes };
        }
      }
    }
    if (found) return found;
    if (!fallback) {
      throw new ConflictException({
        status: 409,
        title: 'No crewed flights ahead',
        detail:
          'No flight in the next hours has crew rostered. Move the clock and try again.',
      });
    }
    return fallback;
  }

  /** A departure from the hub that the delayed flight's passengers could connect to, until the delay. */
  private async onwardFor(
    leg: OpsLegRow,
    minutes: number,
    except?: string,
  ): Promise<OpsLegRow | null> {
    const found = await this.legs.opsLegs({
      stdFrom: new Date(leg.sta.getTime() + 60 * MIN),
      stdTo: new Date(leg.sta.getTime() + (minutes - 30) * MIN),
      statuses: ['SCHEDULED'],
    });
    return (
      found.find(
        (l) =>
          l.origin === HUB && l.destination !== leg.origin && l.id !== except,
      ) ?? null
    );
  }

  /** A hub departure on a route with other flights soon after, so passengers have options. */
  private pickCancel(fromHub: OpsLegRow[], all: OpsLegRow[]): OpsLegRow | null {
    const options = (l: OpsLegRow) =>
      all.filter(
        (o) =>
          o.id !== l.id &&
          o.origin === l.origin &&
          o.destination === l.destination &&
          o.std > l.std,
      ).length;
    return (
      fromHub.find((l) => options(l) >= 2) ??
      fromHub.find((l) => options(l) >= 1) ??
      fromHub[0] ??
      null
    );
  }

  private async seedPassengers(
    cancel: OpsLegRow,
    delay: { leg: OpsLegRow; minutes: number },
    now: Date,
  ): Promise<number> {
    const daysAgo = (d: number) => new Date(now.getTime() - d * 24 * HOUR);
    const passengerEmail =
      DEMO_ACCOUNTS.find((a) => a.role === 'PASSENGER')?.email ?? '';
    const passengerId = await userIdByEmail(this.prisma, passengerEmail);
    const bookings: DemoBooking[] = [
      {
        legIds: [cancel.id],
        email: passengerEmail,
        userId: passengerId,
        createdAt: daysAgo(9),
        passengers: [{ firstName: 'Ada', lastName: 'Passenger' }],
      },
      {
        legIds: [cancel.id],
        email: 'chinedu.eze@example.com',
        createdAt: daysAgo(3),
        passengers: [
          { firstName: 'Chinedu', lastName: 'Eze', loyaltyTier: 'GOLD' },
        ],
      },
      {
        legIds: [cancel.id],
        email: 'funmi.adeyemi@example.com',
        createdAt: daysAgo(6),
        passengers: [
          { firstName: 'Funmilayo', lastName: 'Adeyemi', ssrCodes: ['WCHR'] },
        ],
      },
      {
        legIds: [cancel.id],
        email: 'okon.family@example.com',
        createdAt: daysAgo(12),
        passengers: [
          {
            firstName: 'Tobi',
            lastName: 'Okon',
            type: 'CHD',
            ssrCodes: ['UMNR'],
          },
        ],
      },
      {
        legIds: [cancel.id],
        email: 'musa.family@example.com',
        createdAt: daysAgo(20),
        passengers: [
          { firstName: 'Ibrahim', lastName: 'Musa' },
          { firstName: 'Hauwa', lastName: 'Musa' },
          { firstName: 'Zainab', lastName: 'Musa', type: 'CHD' },
          { firstName: 'Yusuf', lastName: 'Musa', type: 'INF' },
        ],
      },
      {
        legIds: [cancel.id],
        email: 'kemi.ojo@example.com',
        createdAt: daysAgo(30),
        passengers: [
          { firstName: 'Kemi', lastName: 'Ojo', loyaltyTier: 'SILVER' },
        ],
      },
      {
        legIds: [cancel.id],
        email: 'ifeanyi.nwosu@example.com',
        createdAt: daysAgo(1),
        passengers: [{ firstName: 'Ifeanyi', lastName: 'Nwosu' }],
      },
    ];

    // Two passengers connect at LOS off the delayed flight; the delay breaks their connection.
    const onward = await this.onwardFor(delay.leg, delay.minutes, cancel.id);
    if (onward) {
      bookings.push(
        {
          legIds: [delay.leg.id, onward.id],
          email: 'grace.danjuma@example.com',
          createdAt: daysAgo(15),
          passengers: [
            { firstName: 'Grace', lastName: 'Danjuma', loyaltyTier: 'GOLD' },
          ],
        },
        {
          legIds: [delay.leg.id, onward.id],
          email: 'emeka.uche@example.com',
          createdAt: daysAgo(4),
          passengers: [{ firstName: 'Emeka', lastName: 'Uche' }],
        },
      );
    }
    return (await createDemoBookings(this.prisma, bookings, now)).length;
  }
}

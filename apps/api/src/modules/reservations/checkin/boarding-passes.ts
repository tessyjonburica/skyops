import {
  BOARDING_STARTS_MINUTES,
  boardingGroup,
  boardingPassPayload,
  FareClass,
  localTime,
  type BoardingPass,
} from '@skyops/domain';
import type { LegSummary } from '../../schedule/index.js';
import type { BookingRow } from '../bookings/booking-view.js';

const TYPE_ORDER = { ADT: 0, CHD: 1, INF: 2 } as const;

/**
 * Boarding passes for the booking's checked-in segments, optionally only on some flights.
 * Ordered by departure, then adults, children and infants.
 */
export function boardingPasses(
  row: BookingRow,
  legs: LegSummary[],
  onlyLegIds?: string[],
): BoardingPass[] {
  const legById = new Map(legs.map((l) => [l.id, l]));
  const paxById = new Map(row.passengers.map((p) => [p.id, p]));
  return row.segments
    .filter(
      (s) =>
        (s.status === 'CHECKED_IN' || s.status === 'BOARDED') &&
        s.boardingSeq !== null &&
        (!onlyLegIds || onlyLegIds.includes(s.legId)),
    )
    .map((s) => {
      const leg = legById.get(s.legId);
      const pax = paxById.get(s.passengerId);
      if (!leg || !pax) throw new Error(`Segment ${s.id} is missing data`);
      return { s, leg, pax };
    })
    .sort(
      (a, b) =>
        a.leg.std.getTime() - b.leg.std.getTime() ||
        TYPE_ORDER[a.pax.type] - TYPE_ORDER[b.pax.type] ||
        (a.s.boardingSeq ?? 0) - (b.s.boardingSeq ?? 0),
    )
    .map(({ s, leg, pax }) => {
      const fareClass = FareClass.parse(s.fareBucket.code);
      const departs = leg.etd && leg.etd > leg.std ? leg.etd : leg.std;
      const boarding = new Date(
        departs.getTime() - BOARDING_STARTS_MINUTES * 60_000,
      );
      const seatNo = pax.type === 'INF' ? null : (s.seat?.seatNo ?? null);
      const sequence = s.boardingSeq ?? 0;
      return {
        segmentId: s.id,
        passengerName: `${pax.firstName} ${pax.lastName}`,
        passengerType: pax.type,
        locator: row.locator,
        ticketNumber: s.ticket?.number ?? null,
        flightNo: leg.flightNo,
        origin: leg.origin,
        destination: leg.destination,
        originCity: leg.originCity,
        destinationCity: leg.destinationCity,
        serviceDate: leg.serviceDate,
        departureUtc: departs.toISOString(),
        departureLocal: localTime(departs, leg.originTimeZone),
        boardingUtc: boarding.toISOString(),
        boardingLocal: localTime(boarding, leg.originTimeZone),
        gate: leg.gate,
        seatNo,
        fareClass,
        group: boardingGroup(fareClass),
        sequence,
        qrPayload: boardingPassPayload({
          lastName: pax.lastName,
          firstName: pax.firstName,
          locator: row.locator,
          origin: leg.origin,
          destination: leg.destination,
          flightNo: leg.flightNo,
          serviceDate: leg.serviceDate,
          seatNo,
          sequence,
        }),
      };
    });
}

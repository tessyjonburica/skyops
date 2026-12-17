import { addDays, isoWeekday, zonedTimeToUtc } from '@skyops/domain';

/** A recurring schedule line, as stored in schedule_entries. */
export interface ScheduleLine {
  flightNo: string;
  daysOfWeek: number[];
  departureLocal: string;
  /** Inclusive validity, calendar dates "YYYY-MM-DD". */
  validFrom: string;
  validTo: string;
  route: {
    id: string;
    blockMinutes: number;
    originTimeZone: string;
  };
}

/** A dated flight leg to create. */
export interface PlannedLeg {
  flightNo: string;
  /** Local calendar date of departure at the origin. */
  serviceDate: string;
  routeId: string;
  std: Date;
  sta: Date;
}

/**
 * Expands schedule lines into dated legs for `days` calendar days starting at `firstDate`.
 * Pure and deterministic: the same lines and dates always give the same legs.
 */
export function planLegs(
  lines: ScheduleLine[],
  firstDate: string,
  days: number,
): PlannedLeg[] {
  const legs: PlannedLeg[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(firstDate, i);
    const weekday = isoWeekday(date);
    for (const line of lines) {
      if (date < line.validFrom || date > line.validTo) continue;
      if (!line.daysOfWeek.includes(weekday)) continue;
      const std = zonedTimeToUtc(
        date,
        line.departureLocal,
        line.route.originTimeZone,
      );
      const sta = new Date(std.getTime() + line.route.blockMinutes * 60_000);
      legs.push({
        flightNo: line.flightNo,
        serviceDate: date,
        routeId: line.route.id,
        std,
        sta,
      });
    }
  }
  return legs.sort(
    (a, b) =>
      a.std.getTime() - b.std.getTime() || a.flightNo.localeCompare(b.flightNo),
  );
}

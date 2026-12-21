import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/* Swagger shapes for the ops module; the Zod schemas and types in @skyops/domain (ops.ts) are the truth. */

const LEG_STATUSES = [
  'SCHEDULED',
  'DELAYED',
  'BOARDING',
  'DEPARTED',
  'AIRBORNE',
  'DIVERTED',
  'LANDED',
  'ARRIVED',
  'CANCELLED',
];
const MANUAL_STATUSES = [
  'BOARDING',
  'DEPARTED',
  'AIRBORNE',
  'LANDED',
  'ARRIVED',
  'CANCELLED',
  'DIVERTED',
];
const VERDICTS = ['LEGAL', 'WARNING', 'ILLEGAL'];
const TASKS = ['DEBOARD', 'CLEAN', 'CATER', 'FUEL', 'BOARD'];
const ts = { type: String, format: 'date-time', nullable: true } as const;

export class OpsLegDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'SKO100' }) flightNo!: string;
  @ApiProperty({ format: 'date' }) serviceDate!: string;
  @ApiProperty({ example: 'LOS' }) origin!: string;
  @ApiProperty({ example: 'ABV' }) destination!: string;
  @ApiProperty({ example: 'Africa/Lagos' }) originTimeZone!: string;
  @ApiProperty({ example: 'Africa/Lagos' }) destinationTimeZone!: string;
  @ApiProperty({ enum: LEG_STATUSES, enumName: 'LegStatus' }) status!: string;
  @ApiProperty({ format: 'date-time' }) std!: string;
  @ApiProperty({ format: 'date-time' }) sta!: string;
  @ApiProperty(ts) etd!: string | null;
  @ApiProperty(ts) eta!: string | null;
  @ApiProperty(ts) atd!: string | null;
  @ApiProperty(ts) ata!: string | null;
  @ApiProperty({
    example: 35,
    description: 'Departure delay against schedule, minutes',
  })
  delayMin!: number;
  @ApiProperty({ type: String, nullable: true, example: '5N-SKC' }) tail!:
    string | null;
  @ApiProperty({ example: 'B735' }) aircraftType!: string;
  @ApiProperty({ type: String, nullable: true, example: 'D2' }) gate!:
    string | null;
  @ApiProperty({ example: 120 }) seatsTotal!: number;
  @ApiProperty({ example: 96 }) booked!: number;
  @ApiProperty({ enum: VERDICTS, enumName: 'LegalityVerdict', nullable: true })
  crewLegality!: string | null;
  @ApiProperty({ example: 6 }) crewCount!: number;
  @ApiProperty() version!: number;
}

export class LegDelayRequestDto {
  @ApiProperty({ minimum: 1, maximum: 1440, example: 180 }) minutes!: number;
  @ApiProperty({ example: 'Late inbound aircraft' }) cause!: string;
}

export class LegDelayResultDto {
  @ApiProperty({ format: 'uuid' }) legId!: string;
  @ApiProperty({ format: 'uuid' }) disruptionId!: string;
  @ApiProperty({ format: 'date-time' }) etd!: string;
  @ApiProperty({ format: 'date-time' }) eta!: string;
  @ApiProperty() version!: number;
  @ApiProperty({
    description: 'Later flights on the same aircraft delayed by the knock-on',
  })
  knockOns!: number;
}

export class LegStatusChangeDto {
  @ApiProperty({ enum: MANUAL_STATUSES, enumName: 'ManualLegStatus' })
  status!: string;
  @ApiPropertyOptional({
    example: 'Technical fault',
    description: 'Required to cancel or divert',
  })
  cause?: string;
  @ApiPropertyOptional({
    example: 'ABV',
    description: 'Alternate airport, for DIVERTED',
  })
  divertTo?: string;
  @ApiPropertyOptional({
    description: 'The version you saw (optimistic locking)',
  })
  version?: number;
}

export class LegGateChangeDto {
  @ApiProperty({ type: String, nullable: true, example: 'D3' }) gate!:
    string | null;
  @ApiPropertyOptional() version?: number;
}

export class OpsKpisDto {
  @ApiProperty({ format: 'date' }) date!: string;
  @ApiProperty() flights!: number;
  @ApiProperty({ type: Number, nullable: true, example: 82.5 }) onTimePct!:
    number | null;
  @ApiProperty() departed!: number;
  @ApiProperty() delayed!: number;
  @ApiProperty() cancelled!: number;
  @ApiProperty() diverted!: number;
  @ApiProperty({ example: 34 }) avgDelayMin!: number;
  @ApiProperty({ type: Number, nullable: true, example: 74.2 }) loadFactorPct!:
    number | null;
  @ApiProperty() passengersAffected!: number;
}

export class OpsAlertDto {
  @ApiProperty() id!: string;
  @ApiProperty({
    enum: [
      'DELAY',
      'CANCELLED',
      'DIVERTED',
      'GATE_CONFLICT',
      'NO_GATE',
      'CREW_ILLEGAL',
      'TURNAROUND_SHORT',
      'NO_AIRCRAFT',
    ],
    enumName: 'AlertKind',
  })
  kind!: string;
  @ApiProperty({ enum: ['critical', 'warning', 'info'] }) severity!: string;
  @ApiProperty({ format: 'uuid' }) legId!: string;
  @ApiProperty() flightNo!: string;
  @ApiProperty() title!: string;
  @ApiProperty() detail!: string;
}

export class GateSlotDto {
  @ApiProperty({ format: 'uuid' }) legId!: string;
  @ApiProperty() flightNo!: string;
  @ApiProperty() destination!: string;
  @ApiProperty({ type: String, nullable: true }) tail!: string | null;
  @ApiProperty() aircraftType!: string;
  @ApiProperty({ enum: LEG_STATUSES, enumName: 'LegStatus' }) status!: string;
  @ApiProperty({ format: 'date-time' }) from!: string;
  @ApiProperty({ format: 'date-time' }) to!: string;
}

export class GateDto {
  @ApiProperty({ example: 'D1' }) code!: string;
  @ApiProperty({ enum: ['NARROW_BODY', 'WIDE_BODY'], enumName: 'GateSize' })
  size!: string;
  @ApiProperty() isActive!: boolean;
  @ApiProperty({ type: [GateSlotDto] }) slots!: GateSlotDto[];
}

export class GateIssueDto {
  @ApiProperty({
    enum: ['OVERLAP', 'SIZE', 'INACTIVE'],
    enumName: 'GateIssueKind',
  })
  kind!: string;
  @ApiProperty({ format: 'uuid' }) legId!: string;
  @ApiPropertyOptional({ format: 'uuid' }) otherLegId?: string;
  @ApiProperty() message!: string;
}

export class GatePlanDto {
  @ApiProperty({ example: 'LOS' }) airport!: string;
  @ApiProperty({ format: 'date' }) date!: string;
  @ApiProperty({ example: 'Africa/Lagos' }) timeZone!: string;
  @ApiProperty({ type: [GateDto] }) gates!: GateDto[];
  @ApiProperty({ type: [GateSlotDto] }) unassigned!: GateSlotDto[];
  @ApiProperty({ type: [GateIssueDto] }) issues!: GateIssueDto[];
}

export class GateAutoAssignResultDto {
  @ApiProperty() airport!: string;
  @ApiProperty({ format: 'date' }) date!: string;
  @ApiProperty() changed!: number;
  @ApiProperty({ type: [String] }) unassigned!: string[];
}

export class TurnaroundTaskDto {
  @ApiProperty({ enum: TASKS, enumName: 'TurnaroundTask' }) task!: string;
  @ApiProperty({ format: 'date-time' }) plannedStart!: string;
  @ApiProperty({ format: 'date-time' }) plannedEnd!: string;
  @ApiProperty({ format: 'date-time' }) estStart!: string;
  @ApiProperty({ format: 'date-time' }) estEnd!: string;
  @ApiProperty(ts) actualStart!: string | null;
  @ApiProperty(ts) actualEnd!: string | null;
  @ApiProperty() overrun!: boolean;
}

export class TurnInboundDto {
  @ApiProperty({ format: 'uuid' }) legId!: string;
  @ApiProperty() flightNo!: string;
  @ApiProperty({ format: 'date-time' }) arrival!: string;
  @ApiProperty({ format: 'date-time' }) scheduledArrival!: string;
}

export class TurnOutboundDto {
  @ApiProperty({ format: 'uuid' }) legId!: string;
  @ApiProperty() flightNo!: string;
  @ApiProperty({ format: 'date-time' }) departure!: string;
  @ApiProperty({ format: 'date-time' }) scheduledDeparture!: string;
  @ApiProperty({ enum: LEG_STATUSES, enumName: 'LegStatus' }) status!: string;
}

export class TurnaroundDto {
  @ApiProperty() airport!: string;
  @ApiProperty({ type: TurnInboundDto, nullable: true })
  inbound!: TurnInboundDto | null;
  @ApiProperty({ type: TurnOutboundDto }) outbound!: TurnOutboundDto;
  @ApiProperty() minTurnaroundMin!: number;
  @ApiProperty() groundMin!: number;
  @ApiProperty() short!: boolean;
  @ApiProperty({ type: [TurnaroundTaskDto] }) tasks!: TurnaroundTaskDto[];
}

export class AircraftLegDto {
  @ApiProperty({ format: 'uuid' }) legId!: string;
  @ApiProperty() flightNo!: string;
  @ApiProperty() origin!: string;
  @ApiProperty() destination!: string;
  @ApiProperty({ enum: LEG_STATUSES, enumName: 'LegStatus' }) status!: string;
  @ApiProperty({ format: 'date-time' }) std!: string;
  @ApiProperty({ format: 'date-time' }) sta!: string;
  @ApiProperty({ format: 'date-time' }) dep!: string;
  @ApiProperty({ format: 'date-time' }) arr!: string;
  @ApiProperty() delayMin!: number;
}

export class AircraftDayDto {
  @ApiProperty({ example: '5N-SKC' }) tail!: string;
  @ApiProperty({ example: 'B735' }) aircraftType!: string;
  @ApiProperty({ type: [AircraftLegDto] }) legs!: AircraftLegDto[];
  @ApiProperty({ type: [TurnaroundDto] }) turnarounds!: TurnaroundDto[];
}

export class TurnaroundBoardDto {
  @ApiProperty({ format: 'date' }) date!: string;
  @ApiProperty({ format: 'date-time' }) from!: string;
  @ApiProperty({ format: 'date-time' }) to!: string;
  @ApiProperty({ type: [AircraftDayDto] }) aircraft!: AircraftDayDto[];
}

export class FeedStatusDto {
  @ApiProperty({ enum: ['live', 'replay'], enumName: 'FeedMode' })
  mode!: string;
  @ApiProperty({ enum: ['opensky', 'replay', 'idle'] }) source!: string;
  @ApiProperty() authenticated!: boolean;
  @ApiProperty() watchers!: number;
  @ApiProperty(ts) lastPollAt!: string | null;
  @ApiProperty({ type: String, nullable: true }) lastError!: string | null;
  @ApiProperty({ type: Number, nullable: true }) creditsRemaining!:
    number | null;
  @ApiProperty() creditsUsed!: number;
  @ApiProperty(ts) backoffUntil!: string | null;
  @ApiProperty() aircraft!: number;
  @ApiProperty() replaySynthetic!: boolean;
}

export class FeedChangeDto {
  @ApiProperty({ enum: ['live', 'replay'], enumName: 'FeedMode' })
  mode!: string;
}

export class PositionDto {
  @ApiProperty() icao24!: string;
  @ApiProperty({ type: String, nullable: true }) callsign!: string | null;
  @ApiProperty() lat!: number;
  @ApiProperty() lon!: number;
  @ApiProperty({ type: Number, nullable: true }) altitudeM!: number | null;
  @ApiProperty({ type: Number, nullable: true }) speedMs!: number | null;
  @ApiProperty({ type: Number, nullable: true }) heading!: number | null;
  @ApiProperty() onGround!: boolean;
  @ApiProperty({ format: 'date-time' }) observedAt!: string;
  @ApiProperty({ enum: ['opensky', 'replay', 'simulated'] }) source!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) legId!:
    string | null;
  @ApiProperty({ type: String, nullable: true }) flightNo!: string | null;
}

export class PositionsUpdateDto {
  @ApiProperty({ format: 'date-time' }) at!: string;
  @ApiProperty({ type: FeedStatusDto }) feed!: FeedStatusDto;
  @ApiProperty({ type: [PositionDto] }) positions!: PositionDto[];
}

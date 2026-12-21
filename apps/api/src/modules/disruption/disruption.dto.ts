import {
  ApiExtraModels,
  ApiProperty,
  ApiPropertyOptional,
  getSchemaPath,
} from '@nestjs/swagger';
import { PaxPassengerDto, RebookJourneyDto } from '../reservations/index.js';

/* Swagger shapes for the disruption engine; the types in @skyops/domain (disruption.ts) are the truth. */

const PLAN_STATUSES = [
  'PROPOSED',
  'APPROVED',
  'APPLIED',
  'ROLLED_BACK',
  'STALE',
  'DISCARDED',
];
const RANKS = ['CAPTAIN', 'FIRST_OFFICER', 'PURSER', 'CABIN_CREW'];
const VERDICTS = ['LEGAL', 'WARNING', 'ILLEGAL'];
const LINE_STATUS = ['PROPOSED', 'UNRESOLVED'];

export class DisruptionDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) legId!: string;
  @ApiProperty({ example: 'SKO104' }) flightNo!: string;
  @ApiProperty({ example: 'LOS–ABV' }) route!: string;
  @ApiProperty({
    enum: ['DELAY', 'CANCEL', 'DIVERT'],
    enumName: 'DisruptionType',
  })
  type!: 'DELAY' | 'CANCEL' | 'DIVERT';
  @ApiProperty({ type: Number, nullable: true, example: 240 })
  minutes!: number | null;
  @ApiProperty({ type: String, nullable: true, example: 'ACC' })
  divertTo!: string | null;
  @ApiProperty({ example: 'Aircraft technical fault (AOG)' }) cause!: string;
  @ApiProperty({ enum: ['MANUAL', 'DETECTED'] }) source!: 'MANUAL' | 'DETECTED';
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
}

export class CrewFindingDto {
  @ApiProperty({ example: 'rest-before-duty' }) rule!: string;
  @ApiProperty() message!: string;
}

export class CrewPersonDto {
  @ApiProperty({ format: 'uuid' }) crewId!: string;
  @ApiProperty({ example: 'Amaka Nwosu' }) name!: string;
  @ApiProperty({ example: 'SK1004' }) staffNo!: string;
  @ApiProperty({ enum: RANKS, enumName: 'CrewRank' }) rank!: string;
}

export class CrewOptionDto extends CrewPersonDto {
  @ApiProperty({ enum: ['STANDBY', 'DAY_OFF'] }) source!: 'STANDBY' | 'DAY_OFF';
  @ApiProperty({ format: 'uuid' }) freedAssignmentId!: string;
  @ApiProperty({ enum: ['LEGAL', 'WARNING'] }) verdict!: 'LEGAL' | 'WARNING';
  @ApiProperty({ type: [CrewFindingDto] }) findings!: CrewFindingDto[];
}

export class CrewFromDto extends CrewPersonDto {
  @ApiProperty({ enum: VERDICTS, enumName: 'LegalityVerdict' })
  verdict!: string;
  @ApiProperty() reason!: string;
}

export class CrewLineDto {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: ['CREW'] }) kind!: 'CREW';
  @ApiProperty({ enum: LINE_STATUS }) status!: 'PROPOSED' | 'UNRESOLVED';
  @ApiProperty({ format: 'uuid' }) assignmentId!: string;
  @ApiProperty({ format: 'uuid' }) pairingId!: string;
  @ApiProperty({ example: 'SKO100-20270115' }) pairingCode!: string;
  @ApiProperty({ type: [String] }) flightNos!: string[];
  @ApiProperty({ type: CrewFromDto }) from!: CrewFromDto;
  @ApiProperty({ type: [CrewOptionDto] }) options!: CrewOptionDto[];
  @ApiProperty({ type: [String] }) unresolvedOptions!: string[];
}

export class PaxLineDto {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: ['PAX'] }) kind!: 'PAX';
  @ApiProperty({ enum: LINE_STATUS }) status!: 'PROPOSED' | 'UNRESOLVED';
  @ApiProperty({ format: 'uuid' }) bookingId!: string;
  @ApiProperty({ example: 'K7XQ2M' }) locator!: string;
  @ApiProperty({ example: 1 }) priority!: number;
  @ApiProperty({ type: [String], example: ['Tight connection', 'Gold'] })
  reasons!: string[];
  @ApiProperty({ type: [PaxPassengerDto] }) passengers!: PaxPassengerDto[];
  @ApiProperty({ type: [String] }) segmentIds!: string[];
  @ApiProperty({ format: 'uuid' }) disruptedLegId!: string;
  @ApiProperty({ type: RebookJourneyDto }) from!: RebookJourneyDto;
  @ApiProperty({ type: [RebookJourneyDto] }) options!: RebookJourneyDto[];
  @ApiProperty() split!: boolean;
  @ApiProperty() refundMinor!: number;
  @ApiProperty() voucherMinor!: number;
  @ApiProperty({ example: 'NGN' }) currency!: string;
}

export class GateLineDto {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: ['GATE'] }) kind!: 'GATE';
  @ApiProperty({ enum: ['PROPOSED'] }) status!: 'PROPOSED';
  @ApiProperty({ format: 'uuid' }) legId!: string;
  @ApiProperty({ example: 'SKO100' }) flightNo!: string;
  @ApiProperty({ example: 'LOS' }) airport!: string;
  @ApiProperty({ type: String, nullable: true, example: 'D2' })
  fromGate!: string | null;
  @ApiProperty({ type: String, nullable: true, example: 'D4' })
  toGate!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  toGateId!: string | null;
  @ApiProperty() reason!: string;
}

export class PlanCountsDto {
  @ApiProperty() crew!: number;
  @ApiProperty() passengers!: number;
  @ApiProperty() gates!: number;
  @ApiProperty() unresolved!: number;
}

export class PlanTimingsDto {
  @ApiProperty() crewMs!: number;
  @ApiProperty() paxMs!: number;
  @ApiProperty() gateMs!: number;
  @ApiProperty() totalMs!: number;
}

export class PlanUserDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
}

export class RecoveryPlanSummaryDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: PLAN_STATUSES, enumName: 'RecoveryPlanStatus' })
  status!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  appliedAt!: string | null;
  @ApiProperty({ type: [DisruptionDto] }) disruptions!: DisruptionDto[];
  @ApiProperty({ type: PlanCountsDto }) counts!: PlanCountsDto;
}

@ApiExtraModels(CrewLineDto, PaxLineDto, GateLineDto)
export class RecoveryPlanDto extends RecoveryPlanSummaryDto {
  @ApiProperty({
    description: 'Data version the plan was built on; send it back to approve.',
  })
  basedOnVersion!: number;
  @ApiProperty({
    type: 'array',
    items: {
      oneOf: [
        { $ref: getSchemaPath(CrewLineDto) },
        { $ref: getSchemaPath(PaxLineDto) },
        { $ref: getSchemaPath(GateLineDto) },
      ],
      discriminator: {
        propertyName: 'kind',
        mapping: {
          CREW: getSchemaPath(CrewLineDto),
          PAX: getSchemaPath(PaxLineDto),
          GATE: getSchemaPath(GateLineDto),
        },
      },
    },
  })
  lines!: Array<CrewLineDto | PaxLineDto | GateLineDto>;
  @ApiProperty({ type: PlanTimingsDto }) timings!: PlanTimingsDto;
  @ApiProperty({ type: PlanUserDto, nullable: true })
  lockedBy!: PlanUserDto | null;
  @ApiProperty() lockedByMe!: boolean;
  @ApiProperty({ type: PlanUserDto, nullable: true })
  approvedBy!: PlanUserDto | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  rolledBackAt!: string | null;
  @ApiProperty({ type: String, nullable: true })
  rollbackBlockedReason!: string | null;
}

export class ApprovePlanRequestDto {
  @ApiProperty({ description: 'basedOnVersion of the plan you reviewed' })
  basedOnVersion!: number;
  @ApiPropertyOptional({ type: [String], description: 'Line ids to leave out' })
  exclude?: string[];
  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: { type: 'integer' },
    description: 'Line id → option index to use instead of the first',
    example: { 'crew-1a2b3c4d': 1 },
  })
  choices?: Record<string, number>;
}

export class PlanIdDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
}

class FlightRefDto {
  @ApiProperty({ format: 'uuid' }) legId!: string;
  @ApiProperty() flightNo!: string;
}

class DelayedRefDto extends FlightRefDto {
  @ApiProperty() minutes!: number;
}

export class BadDayResultDto {
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  planId!: string | null;
  @ApiProperty({ type: [String] }) disruptionIds!: string[];
  @ApiProperty({ type: FlightRefDto }) cancelled!: FlightRefDto;
  @ApiProperty({ type: DelayedRefDto }) delayed!: DelayedRefDto;
  @ApiProperty() bookingsCreated!: number;
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/* Swagger shapes for the crew module; the Zod schemas and types in @skyops/domain (crew.ts) are the truth. */

const RANKS = ['CAPTAIN', 'FIRST_OFFICER', 'PURSER', 'CABIN_CREW'];
const VERDICTS = ['LEGAL', 'WARNING', 'ILLEGAL'];

export class LegalityFindingDto {
  @ApiProperty({
    example: 'FDP',
    description:
      'FLIGHT_TIME, FDP, REST, WEEKLY_REST, CUMULATIVE_FDP, CUMULATIVE_FLIGHT_TIME, QUALIFICATION, LICENCE, OVERLAP, DAY_OFF',
  })
  rule!: string;
  @ApiProperty({ enum: VERDICTS, enumName: 'LegalityVerdict' })
  verdict!: string;
  @ApiProperty({ example: 820 }) actualMinutes!: number;
  @ApiProperty({ example: 720 }) limitMinutes!: number;
  @ApiProperty({
    example:
      'FDP would be 13h40m; limit for a 06:30 report with 4 legs is 12h00m.',
  })
  message!: string;
}

export class RuleSetDto {
  @ApiProperty({ example: 'faa-117-simplified' }) key!: string;
  @ApiProperty() version!: number;
  @ApiProperty() name!: string;
  @ApiProperty() source!: string;
  @ApiProperty({ enum: ['FLIGHT_CREW', 'CABIN_CREW'] }) appliesTo!: string;
  @ApiProperty() isActive!: boolean;
}

export class CrewMemberDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'SK1001' }) staffNo!: string;
  @ApiProperty({ example: 'Adaeze Okafor' }) name!: string;
  @ApiProperty({ enum: RANKS, enumName: 'CrewRank' }) rank!: string;
  @ApiProperty({ example: 'LOS' }) base!: string;
  @ApiProperty({ type: [String], example: ['B735', 'B738'] })
  qualifications!: string[];
  @ApiProperty({ format: 'date' }) licenceExpiry!: string;
  @ApiProperty({ example: 'FAA Part 117 (simplified)' }) ruleSet!: string;
}

export class DutyLegDto {
  @ApiProperty({ format: 'uuid' }) legId!: string;
  @ApiProperty({ example: 'SKO100' }) flightNo!: string;
  @ApiProperty({ example: 'LOS' }) origin!: string;
  @ApiProperty({ example: 'ABV' }) destination!: string;
  @ApiProperty({ example: 'Africa/Lagos' }) originTimeZone!: string;
  @ApiProperty({ example: 'Africa/Lagos' }) destinationTimeZone!: string;
  @ApiProperty({ example: 'B735' }) aircraftType!: string;
  @ApiProperty({ format: 'date-time' }) std!: string;
  @ApiProperty({ format: 'date-time' }) sta!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) etd!:
    string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) eta!:
    string | null;
  @ApiProperty({ example: 'SCHEDULED' }) status!: string;
  @ApiProperty({ example: 0 }) delayMinutes!: number;
}

export class RosterDutyDto {
  @ApiProperty({ format: 'uuid' }) assignmentId!: string;
  @ApiProperty({
    enum: ['FLIGHT', 'STANDBY', 'DEADHEAD', 'OFF'],
    enumName: 'RosterDutyType',
  })
  type!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) pairingId!:
    string | null;
  @ApiProperty({ type: String, nullable: true, example: 'SKO100-20270115' })
  pairingCode!: string | null;
  @ApiProperty({ example: 'LOS–ABV–LOS–ABV–LOS' }) label!: string;
  @ApiProperty({ format: 'date-time', description: 'Report time (UTC)' })
  startAt!: string;
  @ApiProperty({
    format: 'date-time',
    description: 'Release time (UTC), live with delays',
  })
  endAt!: string;
  @ApiProperty({ type: [DutyLegDto] }) legs!: DutyLegDto[];
  @ApiProperty() flightMinutes!: number;
  @ApiProperty({ enum: VERDICTS, enumName: 'LegalityVerdict' })
  verdict!: string;
  @ApiProperty({
    type: [LegalityFindingDto],
    description: 'Problems only, worst first',
  })
  findings!: LegalityFindingDto[];
  @ApiProperty() acknowledged!: boolean;
}

export class CrewRosterDto {
  @ApiProperty({ type: CrewMemberDto }) crew!: CrewMemberDto;
  @ApiProperty({ enum: VERDICTS, enumName: 'LegalityVerdict' })
  verdict!: string;
  @ApiProperty({ type: [RosterDutyDto] }) duties!: RosterDutyDto[];
  @ApiProperty() flightMinutes28d!: number;
}

export class RosterSummaryDto {
  @ApiProperty() legal!: number;
  @ApiProperty() warning!: number;
  @ApiProperty() illegal!: number;
  @ApiProperty() openPositions!: number;
}

export class RosterGridDto {
  @ApiProperty({ format: 'date' }) from!: string;
  @ApiProperty({ format: 'date' }) to!: string;
  @ApiProperty({ example: 'Africa/Lagos' }) timeZone!: string;
  @ApiProperty({ type: [CrewRosterDto] }) crew!: CrewRosterDto[];
  @ApiProperty({ type: RosterSummaryDto }) summary!: RosterSummaryDto;
}

export class RankCountDto {
  @ApiProperty() CAPTAIN!: number;
  @ApiProperty() FIRST_OFFICER!: number;
  @ApiProperty() PURSER!: number;
  @ApiProperty() CABIN_CREW!: number;
}

export class PairingCrewDto {
  @ApiProperty({ format: 'uuid' }) crewId!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: RANKS, enumName: 'CrewRank' }) rank!: string;
  @ApiProperty({ format: 'uuid' }) assignmentId!: string;
}

export class PairingDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ example: 'SKO100-20270115' }) code!: string;
  @ApiProperty({ example: 'LOS' }) base!: string;
  @ApiProperty({ format: 'date-time' }) startAt!: string;
  @ApiProperty({ format: 'date-time' }) endAt!: string;
  @ApiProperty({ format: 'date' }) date!: string;
  @ApiProperty({ type: [String] }) aircraftTypes!: string[];
  @ApiProperty({ type: [DutyLegDto] }) legs!: DutyLegDto[];
  @ApiProperty({ type: RankCountDto }) complement!: RankCountDto;
  @ApiProperty({ type: [PairingCrewDto] }) assigned!: PairingCrewDto[];
  @ApiProperty({ type: RankCountDto }) open!: RankCountDto;
}

export class AssignRequestDto {
  @ApiProperty({ format: 'uuid' }) crewId!: string;
  @ApiPropertyOptional({ format: 'uuid', description: 'Assign this pairing…' })
  pairingId?: string;
  @ApiPropertyOptional({
    enum: ['STANDBY', 'OFF'],
    description: '…or standby or a day off',
  })
  dutyType?: string;
  @ApiPropertyOptional({
    format: 'date',
    description: 'Local date for standby or a day off',
  })
  date?: string;
}

export class AssignmentResultDto {
  @ApiProperty({ type: RosterDutyDto }) duty!: RosterDutyDto;
  @ApiProperty({ type: [RosterDutyDto] }) affected!: RosterDutyDto[];
}

export class WhatIfDelayDto {
  @ApiProperty({ format: 'uuid' }) legId!: string;
  @ApiProperty({ minimum: 1, maximum: 1440, example: 180 }) minutes!: number;
}

export class RosterCheckRequestDto {
  @ApiProperty({ format: 'uuid' }) crewId!: string;
  @ApiPropertyOptional({ format: 'uuid' }) pairingId?: string;
  @ApiPropertyOptional({ enum: ['STANDBY', 'OFF'] }) dutyType?: string;
  @ApiPropertyOptional({ format: 'date' }) date?: string;
  @ApiPropertyOptional({
    type: [WhatIfDelayDto],
    description: 'What-if delays, from schedule',
  })
  delays?: WhatIfDelayDto[];
}

export class VerdictChangeDto {
  @ApiProperty({ format: 'uuid' }) assignmentId!: string;
  @ApiProperty() label!: string;
  @ApiProperty({ enum: VERDICTS, enumName: 'LegalityVerdict' }) from!: string;
  @ApiProperty({ enum: VERDICTS, enumName: 'LegalityVerdict' }) to!: string;
}

export class RosterCheckResultDto {
  @ApiProperty({ format: 'uuid' }) crewId!: string;
  @ApiProperty({ enum: VERDICTS, enumName: 'LegalityVerdict' })
  verdict!: string;
  @ApiProperty({ type: RosterDutyDto, nullable: true })
  proposed!: RosterDutyDto | null;
  @ApiProperty({ type: [RosterDutyDto] }) duties!: RosterDutyDto[];
  @ApiProperty({ type: [VerdictChangeDto] }) changed!: VerdictChangeDto[];
}

export class SwapRequestDto {
  @ApiProperty({ format: 'uuid' }) assignmentId!: string;
  @ApiProperty({ format: 'uuid' }) toCrewId!: string;
  @ApiProperty({ example: 'Family event; agreed with colleague' })
  reason!: string;
}

export class SwapPersonDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ enum: RANKS, enumName: 'CrewRank' }) rank!: string;
}

export class SwapDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({
    enum: ['PENDING', 'APPROVED', 'REJECTED'],
    enumName: 'SwapStatus',
  })
  status!: string;
  @ApiProperty() reason!: string;
  @ApiProperty({ format: 'uuid' }) assignmentId!: string;
  @ApiProperty({ type: String, nullable: true }) pairingCode!: string | null;
  @ApiProperty() label!: string;
  @ApiProperty({ format: 'date-time' }) startAt!: string;
  @ApiProperty({ format: 'date-time' }) endAt!: string;
  @ApiProperty({ type: SwapPersonDto }) from!: SwapPersonDto;
  @ApiProperty({ type: SwapPersonDto }) to!: SwapPersonDto;
  @ApiProperty({ enum: VERDICTS, enumName: 'LegalityVerdict' })
  verdict!: string;
  @ApiProperty({ type: [LegalityFindingDto] }) findings!: LegalityFindingDto[];
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  decidedAt!: string | null;
}

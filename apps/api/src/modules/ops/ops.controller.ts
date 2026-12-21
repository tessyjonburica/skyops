import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import {
  FeedChange,
  GateAutoAssignQuery,
  LegDelayRequest,
  LegGateChange,
  LegStatusChange,
  OpsDayQuery,
  OpsLegsQuery,
  type FeedStatus,
  type GateAutoAssignResult,
  type GatePlanView,
  type OpsAlert,
  type OpsKpis,
  type OpsLegView,
  type PositionsUpdate,
  type TurnaroundBoardView,
  type TurnaroundView,
} from '@skyops/domain';
import { z } from 'zod';
import { parseOr400 } from '../../http/zod-body.js';
import { Auth, CurrentUser, type AccessClaims } from '../platform/index.js';
import { FeedService } from './feed/feed.service.js';
import {
  FeedChangeDto,
  FeedStatusDto,
  GateAutoAssignResultDto,
  GatePlanDto,
  LegDelayRequestDto,
  LegDelayResultDto,
  LegGateChangeDto,
  LegStatusChangeDto,
  OpsAlertDto,
  OpsKpisDto,
  OpsLegDto,
  PositionsUpdateDto,
  TurnaroundBoardDto,
  TurnaroundDto,
} from './ops.dto.js';
import { OpsService } from './ops.service.js';

const Id = z.uuid();
const idOf = (raw: string) => parseOr400(Id, raw, 'Invalid flight id');
const GateQuery = z.object({
  airport: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, { error: 'Use a 3-letter airport code' })
    .default('LOS'),
  date: z.iso.date({ error: 'Use a date like 2027-01-15' }).optional(),
});
const withToday = (query: unknown, today: string) => ({
  date: today,
  ...(typeof query === 'object' && query !== null ? query : {}),
});

/**
 * The operations control centre: day-of-operations board, KPIs, alerts, flight actions,
 * gates, turnarounds and the live feed. Ops controllers and admins only. Dates default to
 * today at the hub on the business clock.
 */
@ApiTags('ops')
@Controller('ops')
@Auth('OPS_CONTROLLER', 'ADMIN')
export class OpsController {
  constructor(
    @Inject(OpsService) private readonly ops: OpsService,
    @Inject(FeedService) private readonly feed: FeedService,
  ) {}

  @Get('legs')
  @ApiOperation({
    summary: 'Day of operations board',
    description:
      'Flights by service date, with tail, gate, load and crew legality.',
  })
  @ApiQuery({ name: 'date', required: false, example: '2027-01-15' })
  @ApiQuery({ name: 'status', required: false, example: 'DELAYED,CANCELLED' })
  @ApiQuery({ name: 'airport', required: false, example: 'LOS' })
  @ApiOkResponse({ type: [OpsLegDto] })
  board(@Query() query: unknown): Promise<OpsLegView[]> {
    const q = parseOr400(
      OpsLegsQuery,
      withToday(query, this.ops.today()),
      'Invalid board query',
    );
    return this.ops.board({
      date: q.date,
      ...(q.status && { status: q.status }),
      ...(q.airport && { airport: q.airport }),
    });
  }

  @Get('kpis')
  @ApiOperation({ summary: 'Headline numbers for the KPI strip' })
  @ApiQuery({ name: 'date', required: false, example: '2027-01-15' })
  @ApiQuery({ name: 'airport', required: false, example: 'LOS' })
  @ApiOkResponse({ type: OpsKpisDto })
  kpis(@Query() query: unknown): Promise<OpsKpis> {
    const q = parseOr400(
      OpsDayQuery,
      withToday(query, this.ops.today()),
      'Invalid query',
    );
    return this.ops.kpis(q.date, q.airport);
  }

  @Get('alerts')
  @ApiOperation({
    summary: 'Alert rail: delays, cancellations, crew, gates, short turns',
  })
  @ApiQuery({ name: 'date', required: false, example: '2027-01-15' })
  @ApiQuery({ name: 'airport', required: false, example: 'LOS' })
  @ApiOkResponse({ type: [OpsAlertDto] })
  alerts(@Query() query: unknown): Promise<OpsAlert[]> {
    const q = parseOr400(
      OpsDayQuery,
      withToday(query, this.ops.today()),
      'Invalid query',
    );
    return this.ops.alerts(q.date, q.airport);
  }

  @Post('legs/:id/delay')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Delay a flight',
    description:
      'Sets ETD/ETA `minutes` after schedule, marks the leg DELAYED and records a disruption. Later flights on the same aircraft are pushed back if their turnaround no longer fits, and crew legality is re-checked.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ type: LegDelayRequestDto })
  @ApiOkResponse({ type: LegDelayResultDto })
  @ApiNotFoundResponse({ description: 'No such flight' })
  @ApiConflictResponse({
    description: 'Already departed, cancelled, or changed by someone else',
  })
  async delay(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: AccessClaims | undefined,
  ): Promise<LegDelayResultDto> {
    const req = parseOr400(LegDelayRequest, body, 'Invalid delay');
    const r = await this.ops.delay(
      idOf(id),
      req.minutes,
      req.cause,
      user?.sub ?? null,
    );
    return {
      legId: idOf(id),
      disruptionId: r.disruptionId,
      etd: r.etd.toISOString(),
      eta: r.eta.toISOString(),
      version: r.version,
      knockOns: r.knockOns,
    };
  }

  @Patch('legs/:id/status')
  @ApiOperation({
    summary: 'Move a flight along, cancel or divert it',
    description:
      'Follows the flight status lifecycle. Cancelling or diverting records a disruption (recovery is Phase 4).',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ type: LegStatusChangeDto })
  @ApiOkResponse({ type: OpsLegDto })
  @ApiBadRequestResponse({ description: 'Invalid change' })
  @ApiConflictResponse({
    description:
      'Not allowed from the current status, or changed by someone else',
  })
  async status(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: AccessClaims | undefined,
  ): Promise<OpsLegView | undefined> {
    const req = parseOr400(LegStatusChange, body, 'Invalid status change');
    return this.ops.changeStatus(idOf(id), req, user?.sub ?? null);
  }

  @Patch('legs/:id/gate')
  @ApiOperation({
    summary: 'Change a flight’s departure gate',
    description: 'Refused if the gate is too small or busy (15-minute buffer).',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ type: LegGateChangeDto })
  @ApiOkResponse({ type: OpsLegDto })
  @ApiConflictResponse({
    description: 'Gate not free, or flight changed by someone else',
  })
  async gate(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: AccessClaims | undefined,
  ): Promise<OpsLegView | undefined> {
    const req = parseOr400(LegGateChange, body, 'Invalid gate change');
    return this.ops.changeGate(
      idOf(id),
      req.gate,
      req.version,
      user?.sub ?? null,
    );
  }

  @Get('legs/:id/turnaround')
  @ApiOperation({
    summary: 'Turnaround tasks before this departure, for the Gantt view',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: TurnaroundDto })
  @ApiNotFoundResponse({
    description: 'No such flight, or no aircraft assigned',
  })
  async turnaround(@Param('id') id: string): Promise<TurnaroundView> {
    return this.ops.turnaroundOf(idOf(id));
  }

  @Get('gates')
  @ApiOperation({
    summary: 'Gate plan at an airport for a day, with conflicts',
  })
  @ApiQuery({ name: 'airport', required: false, example: 'LOS' })
  @ApiQuery({ name: 'date', required: false, example: '2027-01-15' })
  @ApiOkResponse({ type: GatePlanDto })
  gates(@Query() query: unknown): Promise<GatePlanView> {
    const q = parseOr400(GateQuery, query, 'Invalid gate query');
    return this.ops.gatePlan(q.airport, q.date ?? this.ops.today());
  }

  @Post('gates/auto-assign')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Run gate assignment for a day',
    description:
      'Keeps working gates, never moves flights that are boarding or gone, and fills the rest smallest-fitting-gate first.',
  })
  @ApiQuery({ name: 'date', required: false, example: '2027-01-15' })
  @ApiQuery({ name: 'airport', required: false, example: 'LOS' })
  @ApiOkResponse({ type: [GateAutoAssignResultDto] })
  autoAssign(
    @Query() query: unknown,
    @CurrentUser() user: AccessClaims | undefined,
  ): Promise<GateAutoAssignResult[]> {
    const q = parseOr400(
      GateAutoAssignQuery,
      withToday(query, this.ops.today()),
      'Invalid query',
    );
    return this.ops.autoAssignGates(q.date, q.airport, user?.sub ?? null);
  }

  @Get('turnarounds')
  @ApiOperation({ summary: 'Turnaround Gantt: one row per aircraft for a day' })
  @ApiQuery({ name: 'date', required: false, example: '2027-01-15' })
  @ApiQuery({ name: 'airport', required: false, example: 'LOS' })
  @ApiOkResponse({ type: TurnaroundBoardDto })
  turnarounds(@Query() query: unknown): Promise<TurnaroundBoardView> {
    const q = parseOr400(
      OpsDayQuery,
      withToday(query, this.ops.today()),
      'Invalid query',
    );
    return this.ops.turnarounds(q.date, q.airport);
  }

  @Get('feed')
  @ApiOperation({
    summary: 'Live feed status: OpenSky or replay, last poll, credits',
  })
  @ApiOkResponse({ type: FeedStatusDto })
  feedStatus(): FeedStatus {
    return this.feed.status();
  }

  @Post('feed')
  @HttpCode(200)
  @ApiOperation({ summary: 'Switch the map between Live (OpenSky) and Replay' })
  @ApiBody({ type: FeedChangeDto })
  @ApiOkResponse({ type: FeedStatusDto })
  setFeed(@Body() body: unknown): FeedStatus {
    return this.feed.setMode(
      parseOr400(FeedChange, body, 'Invalid feed change').mode,
    );
  }

  @Get('positions')
  @ApiOperation({
    summary: 'Positions on the map now',
    description:
      'The latest feed cycle (runs one if nobody is watching). The ops centre normally gets these over Socket.IO.',
  })
  @ApiOkResponse({ type: PositionsUpdateDto })
  async positions(): Promise<PositionsUpdate> {
    if (!this.feed.latest() || this.feed.status().source === 'idle')
      await this.feed.cycle();
    const latest = this.feed.latest();
    if (!latest) throw new Error('Feed produced nothing');
    return latest;
  }
}

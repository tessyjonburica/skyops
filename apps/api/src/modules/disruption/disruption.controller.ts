import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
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
  ApprovePlanRequest,
  PlanListQuery,
  type BadDayResult,
  type RecoveryPlanSummary,
  type RecoveryPlanView,
} from '@skyops/domain';
import { z } from 'zod';
import { parseOr400 } from '../../http/zod-body.js';
import { Auth, CurrentUser, type AccessClaims } from '../platform/index.js';
import { BadDayService } from './bad-day.service.js';
import {
  ApprovePlanRequestDto,
  BadDayResultDto,
  PlanIdDto,
  RecoveryPlanDto,
  RecoveryPlanSummaryDto,
} from './disruption.dto.js';
import { RecoveryService } from './recovery.service.js';

const idOf = (raw: string) => parseOr400(z.uuid(), raw, 'Invalid plan id');

/**
 * Recovery plans: list, open (locks the plan to you), approve and apply, roll back, regenerate,
 * and the seeded bad-day scenario. Ops controllers and admins only.
 */
@ApiTags('disruption')
@Controller()
@Auth('OPS_CONTROLLER', 'ADMIN')
export class DisruptionController {
  constructor(
    @Inject(RecoveryService) private readonly recovery: RecoveryService,
    @Inject(BadDayService) private readonly badDay: BadDayService,
  ) {}

  @Get('recovery-plans')
  @ApiOperation({ summary: 'Recovery plans, newest first' })
  @ApiQuery({ name: 'status', required: false, example: 'PROPOSED' })
  @ApiOkResponse({ type: [RecoveryPlanSummaryDto] })
  list(@Query() query: unknown): Promise<RecoveryPlanSummary[]> {
    const q = parseOr400(PlanListQuery, query, 'Invalid query');
    return this.recovery.list(q.status);
  }

  @Get('disruptions/:id/plan')
  @ApiOperation({
    summary: 'Proposed recovery plan for a disruption',
    description: 'Builds it if the disruption has none yet.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: RecoveryPlanDto })
  @ApiNotFoundResponse({ description: 'No such disruption' })
  async forDisruption(
    @Param('id') id: string,
    @CurrentUser() user: AccessClaims,
  ): Promise<RecoveryPlanView> {
    const planId = await this.recovery.propose(
      parseOr400(z.uuid(), id, 'Invalid disruption id'),
    );
    if (!planId) {
      throw new NotFoundException({ status: 404, title: 'No such disruption' });
    }
    return this.recovery.view(planId, user.sub);
  }

  @Get('recovery-plans/:id')
  @ApiOperation({ summary: 'A recovery plan, read-only (does not lock it)' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: RecoveryPlanDto })
  @ApiNotFoundResponse({ description: 'No such plan' })
  view(
    @Param('id') id: string,
    @CurrentUser() user: AccessClaims,
  ): Promise<RecoveryPlanView> {
    return this.recovery.view(idOf(id), user.sub);
  }

  @Post('recovery-plans/:id/open')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Open a plan for review',
    description: `Locks a proposed plan to you, so two controllers can't apply it at once. The lock lapses after 15 minutes; opening again renews it.`,
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: RecoveryPlanDto })
  open(
    @Param('id') id: string,
    @CurrentUser() user: AccessClaims,
  ): Promise<RecoveryPlanView> {
    return this.recovery.open(idOf(id), user.sub);
  }

  @Post('recovery-plans/:id/release')
  @HttpCode(204)
  @ApiOperation({ summary: 'Let go of a plan you opened' })
  @ApiParam({ name: 'id', format: 'uuid' })
  release(
    @Param('id') id: string,
    @CurrentUser() user: AccessClaims,
  ): Promise<void> {
    return this.recovery.release(idOf(id), user.sub);
  }

  @Post('recovery-plans/:id/approve')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Approve and apply a plan',
    description:
      'Applies every included line in one transaction: crew replacements, rebookings with offers to the passengers, and gate changes. Leave lines out with `exclude`, or pick another option with `choices`. Refused if someone else has the plan open; a plan whose data changed since it was built is marked STALE.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ type: ApprovePlanRequestDto })
  @ApiOkResponse({ type: RecoveryPlanDto })
  @ApiConflictResponse({
    description:
      'Locked by another controller, stale, already applied, or a line no longer works',
  })
  approve(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentUser() user: AccessClaims,
  ): Promise<RecoveryPlanView> {
    return this.recovery.approve(
      idOf(id),
      parseOr400(ApprovePlanRequest, body, 'Invalid approval'),
      user.sub,
    );
  }

  @Post('recovery-plans/:id/rollback')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Roll an applied plan back',
    description:
      'Restores the stored before-state in one transaction. Refused once a passenger has answered an offer or a flight in the plan has left.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: RecoveryPlanDto })
  @ApiConflictResponse({
    description: 'Not applied, or can no longer be undone',
  })
  rollback(
    @Param('id') id: string,
    @CurrentUser() user: AccessClaims,
  ): Promise<RecoveryPlanView> {
    return this.recovery.rollback(idOf(id), user.sub);
  }

  @Post('recovery-plans/:id/regenerate')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Build a fresh plan from the current data',
    description:
      'For a stale plan, or to start over. The old plan is discarded.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: PlanIdDto })
  async regenerate(
    @Param('id') id: string,
    @CurrentUser() user: AccessClaims,
  ): Promise<PlanIdDto> {
    return { id: await this.recovery.regenerate(idOf(id), user.sub) };
  }

  @Post('disruptions/bad-day')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Run the seeded bad-day scenario',
    description:
      'Cancels a departure a few hours ahead (with ticketed passengers on it) and delays another long enough to time a crew member out, as one incident with one recovery plan.',
  })
  @ApiOkResponse({ type: BadDayResultDto })
  @ApiConflictResponse({
    description: 'No suitable flights ahead on the clock',
  })
  runBadDay(@CurrentUser() user: AccessClaims): Promise<BadDayResult> {
    return this.badDay.run(user.sub);
  }
}

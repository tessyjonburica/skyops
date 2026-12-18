import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConflictResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import {
  AssignRequest,
  CrewListQuery,
  PairingsQuery,
  RosterRangeQuery,
  SwapListQuery,
  SwapRequest,
  type AssignmentResult,
  type CrewMemberView,
  type CrewRosterView,
  type PairingView,
  type RosterGridView,
  type SwapView,
} from '@skyops/domain';
import { z } from 'zod';
import { parseOr400 } from '../../../http/zod-body.js';
import { Auth, CurrentUser, type AccessClaims } from '../../platform/index.js';
import {
  AssignmentResultDto,
  AssignRequestDto,
  CrewMemberDto,
  CrewRosterDto,
  PairingDto,
  RosterGridDto,
  SwapDto,
  SwapRequestDto,
} from '../crew.dto.js';
import { RosterService } from '../roster/roster.service.js';
import { SwapsService } from '../swaps/swaps.service.js';

const Id = z.uuid();
const idOf = (raw: string) => parseOr400(Id, raw, 'Invalid id');
const RangeOnly = RosterRangeQuery;
const conflictDoc = {
  description:
    'Not legal (with `findings`), no open position, different base or rank, already decided',
};

/** Crew list and rosters with live legality. Schedulers build them; ops can read them. */
@ApiTags('crew')
@Controller()
export class CrewController {
  constructor(
    @Inject(RosterService) private readonly roster: RosterService,
    @Inject(SwapsService) private readonly swaps: SwapsService,
  ) {}

  @Get('crew')
  @Auth('CREW_SCHEDULER', 'OPS_CONTROLLER', 'ADMIN')
  @ApiOperation({ summary: 'Crew members, by rank and staff number' })
  @ApiQuery({
    name: 'rank',
    required: false,
    enum: ['CAPTAIN', 'FIRST_OFFICER', 'PURSER', 'CABIN_CREW'],
  })
  @ApiQuery({ name: 'base', required: false, example: 'LOS' })
  @ApiOkResponse({ type: [CrewMemberDto] })
  crew(@Query() query: unknown): Promise<CrewMemberView[]> {
    return this.roster.crewList(
      parseOr400(CrewListQuery, query, 'Invalid crew query'),
    );
  }

  @Get('crew/:id/roster')
  @Auth('CREW_SCHEDULER', 'OPS_CONTROLLER', 'ADMIN')
  @ApiOperation({
    summary: "One crew member's roster with legality",
    description:
      'Every duty is checked live against current leg times, so delays show at once.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiQuery({ name: 'from', example: '2027-01-15' })
  @ApiQuery({ name: 'to', example: '2027-01-21' })
  @ApiOkResponse({ type: CrewRosterDto })
  @ApiNotFoundResponse({ description: 'No such crew member' })
  crewRoster(
    @Param('id') id: string,
    @Query() query: unknown,
  ): Promise<CrewRosterView> {
    const q = parseOr400(RangeOnly, query, 'Invalid roster range');
    return this.roster.crewRoster(idOf(id), q.from, q.to);
  }

  @Get('roster')
  @Auth('CREW_SCHEDULER', 'OPS_CONTROLLER', 'ADMIN')
  @ApiOperation({
    summary: 'Roster grid: every crew member by day, with legality',
  })
  @ApiQuery({ name: 'from', example: '2027-01-15' })
  @ApiQuery({ name: 'to', example: '2027-01-21' })
  @ApiQuery({
    name: 'rank',
    required: false,
    enum: ['CAPTAIN', 'FIRST_OFFICER', 'PURSER', 'CABIN_CREW'],
  })
  @ApiOkResponse({ type: RosterGridDto })
  grid(@Query() query: unknown): Promise<RosterGridView> {
    return this.roster.grid(
      parseOr400(RosterRangeQuery, query, 'Invalid roster range'),
    );
  }

  @Get('pairings')
  @Auth('CREW_SCHEDULER', 'OPS_CONTROLLER', 'ADMIN')
  @ApiOperation({
    summary: 'Pairings starting on these dates, with crew and open positions',
  })
  @ApiQuery({ name: 'from', example: '2027-01-15' })
  @ApiQuery({ name: 'to', example: '2027-01-15' })
  @ApiQuery({ name: 'open', required: false, enum: ['true', 'false'] })
  @ApiOkResponse({ type: [PairingDto] })
  pairings(@Query() query: unknown): Promise<PairingView[]> {
    return this.roster.pairings(
      parseOr400(PairingsQuery, query, 'Invalid pairings query'),
    );
  }

  @Post('roster/assignments')
  @Auth('CREW_SCHEDULER', 'ADMIN')
  @ApiOperation({
    summary: 'Assign a pairing, standby or a day off',
    description:
      'Runs the legality engine first. An assignment that would be illegal, or would make a later duty illegal, is refused with 409 and the reasons in `findings`. Warnings are allowed and returned.',
  })
  @ApiBody({ type: AssignRequestDto })
  @ApiOkResponse({ type: AssignmentResultDto })
  @ApiConflictResponse(conflictDoc)
  @ApiNotFoundResponse({ description: 'No such crew member or pairing' })
  @HttpCode(200)
  assign(
    @Body() body: unknown,
    @CurrentUser() user: AccessClaims | undefined,
  ): Promise<AssignmentResult> {
    return this.roster.assign(
      parseOr400(AssignRequest, body, 'Invalid assignment'),
      user?.sub ?? null,
    );
  }

  @Delete('roster/assignments/:id')
  @Auth('CREW_SCHEDULER', 'ADMIN')
  @HttpCode(204)
  @ApiOperation({ summary: 'Take an assignment off a roster' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiNoContentResponse({ description: 'Removed' })
  @ApiNotFoundResponse({ description: 'No such assignment' })
  async unassign(
    @Param('id') id: string,
    @CurrentUser() user: AccessClaims | undefined,
  ): Promise<void> {
    await this.roster.unassign(idOf(id), user?.sub ?? null);
  }

  @Get('roster/swaps')
  @Auth('CREW_SCHEDULER', 'OPS_CONTROLLER', 'ADMIN')
  @ApiOperation({
    summary: 'Crew swap requests, newest first; pending ones re-checked live',
  })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['PENDING', 'APPROVED', 'REJECTED'],
  })
  @ApiOkResponse({ type: [SwapDto] })
  listSwaps(@Query() query: unknown): Promise<SwapView[]> {
    return this.swaps.list(
      parseOr400(SwapListQuery, query, 'Invalid swap query').status,
    );
  }

  @Post('roster/swaps')
  @Auth('CREW_SCHEDULER', 'ADMIN')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Request a swap: hand a duty to another crew member of the same rank',
    description:
      'Returns the legality for the receiving crew member; a scheduler then approves or rejects.',
  })
  @ApiBody({ type: SwapRequestDto })
  @ApiOkResponse({ type: SwapDto })
  @ApiConflictResponse(conflictDoc)
  requestSwap(
    @Body() body: unknown,
    @CurrentUser() user: AccessClaims | undefined,
  ): Promise<SwapView> {
    return this.swaps.request(
      parseOr400(SwapRequest, body, 'Invalid swap'),
      user?.sub ?? null,
    );
  }

  @Post('roster/swaps/:id/approve')
  @Auth('CREW_SCHEDULER', 'ADMIN')
  @HttpCode(200)
  @ApiOperation({ summary: 'Approve a swap (legality is checked again first)' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: SwapDto })
  @ApiConflictResponse(conflictDoc)
  approve(
    @Param('id') id: string,
    @CurrentUser() user: AccessClaims | undefined,
  ): Promise<SwapView> {
    return this.swaps.approve(idOf(id), user?.sub ?? null);
  }

  @Post('roster/swaps/:id/reject')
  @Auth('CREW_SCHEDULER', 'ADMIN')
  @HttpCode(200)
  @ApiOperation({ summary: 'Reject a swap' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: SwapDto })
  @ApiConflictResponse(conflictDoc)
  reject(
    @Param('id') id: string,
    @CurrentUser() user: AccessClaims | undefined,
  ): Promise<SwapView> {
    return this.swaps.reject(idOf(id), user?.sub ?? null);
  }
}

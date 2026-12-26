import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
} from '@nestjs/common';
import { ApiBody, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  RosterCheckRequest,
  type RosterCheckResult,
  type RuleSetView,
} from '@skyops/domain';
import { checkDuty, problems, RULE_SETS } from '@skyops/legality';
import { z } from 'zod';
import { PrismaService } from '../../../database/prisma.service.js';
import { parseOr400 } from '../../../http/zod-body.js';
import { Auth } from '../../platform/index.js';
import {
  RosterCheckRequestDto,
  RosterCheckResultDto,
  RuleSetDto,
} from '../crew.dto.js';
import { RosterService } from '../roster/roster.service.js';
import { listRuleSets } from '../rule-sets/rule-sets.js';

const DutySchema = z.object({
  reportAt: z.iso.datetime({ offset: true }),
  releaseAt: z.iso.datetime({ offset: true }),
  flightMinutes: z.number().int().min(0),
  segments: z.number().int().min(0),
});

const isTimeZone = (name: string): boolean => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: name });
    return true;
  } catch {
    return false;
  }
};

const DutyCheckRequest = z.object({
  ruleSet: z.string().default('faa-117-simplified'),
  timeZone: z
    .string()
    .refine(isTimeZone, {
      error: 'Use an IANA time zone, such as Africa/Lagos',
    })
    .default('Africa/Lagos'),
  acclimated: z.boolean().default(true),
  proposed: DutySchema,
  history: z.array(DutySchema).default([]),
});

const toDuty = (d: z.infer<typeof DutySchema>) => ({
  reportAt: new Date(d.reportAt),
  releaseAt: new Date(d.releaseAt),
  flightMinutes: d.flightMinutes,
  segments: d.segments,
});

@ApiTags('crew')
@Controller('legality')
export class LegalityController {
  constructor(
    @Inject(RosterService) private readonly roster: RosterService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  @Get('rule-sets')
  @ApiOperation({
    summary: 'Rule sets and which one is active for each crew type',
  })
  @ApiOkResponse({ type: [RuleSetDto] })
  ruleSets(): Promise<RuleSetView[]> {
    return listRuleSets(this.prisma);
  }

  @Post('check')
  @HttpCode(200)
  @Auth('CREW_SCHEDULER', 'OPS_CONTROLLER', 'ADMIN')
  @ApiOperation({
    summary: 'Dry-run a roster change',
    description:
      "Checks a crew member's roster with a proposed pairing, standby or day off, and optional what-if leg delays. Nothing is saved. `changed` lists duties whose verdict would change.",
  })
  @ApiBody({ type: RosterCheckRequestDto })
  @ApiOkResponse({ type: RosterCheckResultDto })
  check(@Body() body: unknown): Promise<RosterCheckResult> {
    return this.roster.check(
      parseOr400(RosterCheckRequest, body, 'Invalid legality check'),
    );
  }

  /** The engine on its own, with no database: send a duty and earlier duties. */
  @Post('check-duty')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Check one duty against earlier duties (no database)',
    description:
      'A playground for the legality engine: LEGAL, WARNING or ILLEGAL with reasons.',
  })
  checkDuty(@Body() body: unknown) {
    const req = parseOr400(DutyCheckRequest, body, 'Invalid duty check');
    const rules = Object.hasOwn(RULE_SETS, req.ruleSet)
      ? RULE_SETS[req.ruleSet]
      : undefined;
    if (!rules)
      throw new BadRequestException({
        status: 400,
        title: `Unknown rule set: ${req.ruleSet}`,
      });
    const result = checkDuty(
      toDuty(req.proposed),
      {
        timeZone: req.timeZone,
        acclimated: req.acclimated,
        history: req.history.map(toDuty),
      },
      rules,
    );
    return { ...result, problems: problems(result) };
  }
}

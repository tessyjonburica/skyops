import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RULE_SETS, checkDuty, problems } from '@skyops/legality';
import { z } from 'zod';

const DutySchema = z.object({
  reportAt: z.iso.datetime({ offset: true }),
  releaseAt: z.iso.datetime({ offset: true }),
  flightMinutes: z.number().int().min(0),
  segments: z.number().int().min(0),
});

const CheckRequest = z.object({
  ruleSet: z.string().default('faa-117-simplified'),
  timeZone: z.string().default('Africa/Lagos'),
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

/**
 * Dry-run legality check. Works today without a database, which makes it a good first demo:
 * send a proposed duty and earlier duties, get LEGAL / WARNING / ILLEGAL with reasons.
 */
@ApiTags('crew')
@Controller('legality')
export class LegalityController {
  @Get('rule-sets')
  ruleSets() {
    return Object.values(RULE_SETS).map(
      ({ id, name, version, source, appliesTo }) => ({
        id,
        name,
        version,
        source,
        appliesTo,
      }),
    );
  }

  @Post('check')
  check(@Body() body: unknown) {
    const parsed = CheckRequest.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues);
    const req = parsed.data;
    const rules = RULE_SETS[req.ruleSet];
    if (!rules)
      throw new BadRequestException(`Unknown rule set: ${req.ruleSet}`);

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

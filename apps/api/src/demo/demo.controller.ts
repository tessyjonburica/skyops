import { Controller, HttpCode, Inject, Post } from '@nestjs/common';
import {
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import { Auth } from '../modules/platform/index.js';
import { DemoResetService } from './demo-reset.service.js';
import type { ResetSummary } from './demo-seed.js';

class DemoResetResultDto {
  @ApiProperty({ format: 'date' }) firstDate!: string;
  @ApiProperty({ format: 'date' }) lastDate!: string;
  @ApiProperty() legs!: number;
  @ApiProperty() legsCreated!: number;
  @ApiProperty() fareBucketsLoaded!: number;
  @ApiProperty() seatsSold!: number;
  @ApiProperty() demoUsers!: number;
  @ApiProperty() bookingsRemoved!: number;
  @ApiProperty() usersRemoved!: number;
}

@ApiTags('admin')
@Controller('admin/demo')
export class DemoController {
  constructor(
    @Inject(DemoResetService) private readonly demo: DemoResetService,
  ) {}

  @Post('reset')
  @HttpCode(200)
  @Auth('ADMIN')
  @ApiOperation({
    summary: 'Reset the shared demo to the seed',
    description:
      'Removes every booking and registered account, puts flights back to plan and seeds again. The schema is untouched. Also runs nightly.',
  })
  @ApiOkResponse({ type: DemoResetResultDto })
  @ApiForbiddenResponse({ description: 'Admins only' })
  reset(): Promise<ResetSummary> {
    return this.demo.reset();
  }
}

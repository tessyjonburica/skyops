import { Module } from '@nestjs/common';
import { OpsModule } from '../modules/ops/index.js';
import { DemoController } from './demo.controller.js';
import { DemoResetService } from './demo-reset.service.js';

/** The shared demo's reset (admin button and nightly). Spans modules through their public APIs. */
@Module({
  imports: [OpsModule],
  controllers: [DemoController],
  providers: [DemoResetService],
})
export class DemoModule {}

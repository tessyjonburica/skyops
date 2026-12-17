import { Module } from '@nestjs/common';
import { DemoController } from './demo.controller.js';
import { DemoResetService } from './demo-reset.service.js';

/** The shared demo's reset (admin button and nightly). Spans modules through their public APIs. */
@Module({
  controllers: [DemoController],
  providers: [DemoResetService],
})
export class DemoModule {}

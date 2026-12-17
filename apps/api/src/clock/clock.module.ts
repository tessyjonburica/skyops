import { Global, Module } from '@nestjs/common';
import { SimulationClock, systemClock, type Clock } from '@skyops/domain';
import { ENV, type Env } from '../config/env.js';
import { ClockController } from './clock.controller.js';
import { CLOCK } from './clock.token.js';

export { CLOCK };

@Global()
@Module({
  controllers: [ClockController],
  providers: [
    {
      provide: CLOCK,
      inject: [ENV],
      useFactory: (env: Env): Clock =>
        env.CLOCK_MODE === 'sim'
          ? new SimulationClock(new Date(env.SIM_START), env.SIM_SPEED)
          : systemClock,
    },
  ],
  exports: [CLOCK],
})
export class ClockModule {}

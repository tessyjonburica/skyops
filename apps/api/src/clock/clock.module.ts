import { Global, Module } from '@nestjs/common';
import { SwitchableClock } from '@skyops/domain';
import { ENV, type Env } from '../config/env.js';
import { ClockController } from './clock.controller.js';
import { CLOCK } from './clock.token.js';

export { CLOCK };

/**
 * The one clock every service reads. It starts as CLOCK_MODE says (sim from SIM_START at
 * SIM_SPEED, or live), and ops or admin can switch it at run time through POST /clock.
 * The state lives in memory: a restart goes back to the configured start.
 */
@Global()
@Module({
  controllers: [ClockController],
  providers: [
    {
      provide: CLOCK,
      inject: [ENV],
      useFactory: (env: Env) =>
        new SwitchableClock(
          env.CLOCK_MODE === 'sim'
            ? {
                mode: 'sim',
                start: new Date(env.SIM_START),
                speed: env.SIM_SPEED,
              }
            : { mode: 'live' },
        ),
    },
  ],
  exports: [CLOCK],
})
export class ClockModule {}

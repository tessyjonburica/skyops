import { Injectable } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/** Paths that keep the server awake or show the time. None of them mean someone changed data. */
const PASSIVE = new Set(['/health', '/ready', '/api/v1/clock']);

/**
 * Remembers whether anyone has used the API lately, so background jobs can leave the database
 * asleep when nobody has.
 */
@Injectable()
export class Activity {
  private recent = false;

  readonly middleware = (
    req: Request,
    _res: Response,
    next: NextFunction,
  ): void => {
    if (!PASSIVE.has(req.path)) this.recent = true;
    next();
  };

  /** True when there was a request since the last call. */
  takeRecent(): boolean {
    const was = this.recent;
    this.recent = false;
    return was;
  }
}

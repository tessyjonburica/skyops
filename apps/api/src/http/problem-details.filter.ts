import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';

/**
 * Every error leaves the API as RFC 9457 (formerly 7807) problem details:
 * `application/problem+json` with type, title, status and detail, plus any extra members the
 * thrower added (errors, unavailable …). Unexpected errors are logged and never leak internals.
 */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Problem');

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    let status: number = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: Record<string, unknown> = {
      title: 'Something went wrong',
      detail: 'An unexpected error happened. Try again.',
    };
    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const response = exception.getResponse();
      body =
        typeof response === 'string'
          ? { title: response }
          : normalise(response as Record<string, unknown>);
    } else {
      this.logger.error(
        exception instanceof Error
          ? (exception.stack ?? exception.message)
          : String(exception),
      );
    }
    res
      .status(status)
      .type('application/problem+json')
      .json({ type: 'about:blank', ...body, status });
  }
}

/** Nest's default shape ({ message, error, statusCode }) becomes title/detail. */
function normalise(r: Record<string, unknown>): Record<string, unknown> {
  if ('title' in r) return r;
  const { message, error, statusCode: _status, ...rest } = r;
  const detail = Array.isArray(message) ? message.join('; ') : message;
  return {
    title: typeof error === 'string' ? error : 'Request failed',
    ...(detail !== undefined && { detail }),
    ...rest,
  };
}

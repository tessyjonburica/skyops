import { BadRequestException } from '@nestjs/common';
import type { z } from 'zod';

/** Parses a request part with a Zod schema; failures become a 400 problem with every issue. */
export function parseOr400<T>(
  schema: z.ZodType<T>,
  value: unknown,
  title: string,
): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new BadRequestException({
      status: 400,
      title,
      detail: parsed.error.issues.map((i) => i.message).join('; '),
      errors: parsed.error.issues.map((i) => ({
        path: i.path,
        message: i.message,
      })),
    });
  }
  return parsed.data;
}

import { BadRequestException, type PipeTransform } from '@nestjs/common';
import { z } from 'zod';

/**
 * Validates a value (usually the body) with a zod schema; `400` on failure,
 * each issue as `path: message`. An issue about the value as a whole, such
 * as an unknown key, is named by `label`: `body` unless told otherwise.
 */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(
    private readonly schema: z.ZodType<T>,
    private readonly label = 'body',
  ) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException(
        result.error.issues.map(
          (issue) => `${issue.path.join('.') || this.label}: ${issue.message}`,
        ),
      );
    }
    return result.data;
  }
}

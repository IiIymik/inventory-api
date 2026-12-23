import type { PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { ProductNotFoundError } from './product-errors.js';

/** Any 8-4-4-4-12 hex UUID, the form Postgres stores; any version. */
const uuidSchema = z.guid();

/**
 * Passes a Product id route parameter through, or throws
 * ProductNotFoundError when it is not a UUID: no Product can have it, and
 * Postgres would reject it with an error rather than find nothing.
 */
export class ProductIdPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!uuidSchema.safeParse(value).success) throw new ProductNotFoundError();
    return value;
  }
}

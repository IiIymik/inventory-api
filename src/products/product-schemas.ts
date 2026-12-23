import { z } from 'zod';
import { unitEnum } from '../database/schema.js';

/** Trimmed, 1–200 characters, not unique. */
export const productNameSchema = z
  .string()
  .trim()
  .min(1, 'Name must not be empty')
  .max(200, 'Name must be at most 200 characters');

/** Trimmed, 1–64 characters of `A–Z a–z 0–9 - _ .`, kept in the case typed. */
export const skuSchema = z
  .string()
  .trim()
  .regex(
    /^[A-Za-z0-9._-]{1,64}$/,
    'SKU must be 1–64 characters of A-Z, a-z, 0-9, "-", "_" or "."',
  );

export const unitSchema = z.enum(unitEnum.enumValues);

// Strict, so a client that sends `stockLevel` learns that only Movements set
// it (docs/adr/0004-stock-level-stored-with-the-product.md).
export const createProductSchema = z.strictObject({
  name: productNameSchema,
  sku: skuSchema,
  unit: unitSchema,
});

export type CreateProductBody = z.infer<typeof createProductSchema>;

export const editProductSchema = createProductSchema.partial();

export type EditProductBody = z.infer<typeof editProductSchema>;

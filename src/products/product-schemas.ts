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

/** One of the Units in the database enum: `pcs`, `kg`, `l`, `m`. */
export const unitSchema = z.enum(unitEnum.enumValues);

/**
 * The body of `POST /products`. Strict, so a client that sends `stockLevel`
 * learns that only Movements set it (docs/adr/0004-stock-level-stored-with-the-product.md).
 */
export const createProductSchema = z.strictObject({
  name: productNameSchema,
  sku: skuSchema,
  unit: unitSchema,
});

/** A Product to create: its name, SKU and Unit, already trimmed and checked. */
export type NewProduct = z.infer<typeof createProductSchema>;

/** The body of `PATCH /products/:id`: any of the fields, under the same rules. */
export const editProductSchema = createProductSchema.partial();

/** The fields of a Product to change; the ones left out stay as they are. */
export type ProductChanges = z.infer<typeof editProductSchema>;

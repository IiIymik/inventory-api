import { z } from 'zod';

/** `numeric(12,3)`: at most 9 digits before the point and 3 after. */
const MAX_WHOLE_DIGITS = 9;
const MAX_DECIMALS = 3;
/** The largest quantity, and Stock level, that fits `numeric(12,3)`. */
export const MAX_QUANTITY = '999999999.999';
const DECIMAL = /^(\d+)(?:\.(\d+))?$/;

/**
 * The canonical decimal string for a quantity, without leading zeros or
 * trailing fractional zeros (`" 02.50 "` → `"2.5"`), or the rule it breaks.
 */
function parseQuantity(text: string): { quantity: string } | { error: string } {
  if (text.startsWith('-')) return { error: 'Quantity must be greater than 0' };
  const match = DECIMAL.exec(text);
  if (!match) return { error: 'Quantity must be a decimal number' };
  const whole = match[1].replace(/^0+(?=\d)/, '');
  const fraction = (match[2] ?? '').replace(/0+$/, '');
  if (fraction.length > MAX_DECIMALS) {
    return { error: `Quantity must have at most ${MAX_DECIMALS} decimals` };
  }
  if (whole.length > MAX_WHOLE_DIGITS) {
    return { error: `Quantity must be at most ${MAX_QUANTITY}` };
  }
  if (/^0+$/.test(whole + fraction)) {
    return { error: 'Quantity must be greater than 0' };
  }
  return { quantity: fraction ? `${whole}.${fraction}` : whole };
}

/**
 * A quantity, as a JSON number or a string: greater than 0, at most three
 * decimals and small enough for `numeric(12,3)`. Answers the canonical
 * decimal string, e.g. `"2.5"` for `2.5` or `" 02.50 "`. Whether it must be
 * whole depends on the Product's Unit, which only the service knows: see
 * isWholeQuantity.
 */
export const quantitySchema = z
  .union([z.number(), z.string()], {
    error: 'Quantity must be a number or a string',
  })
  .transform((value, ctx) => {
    const parsed = parseQuantity(
      typeof value === 'number' ? String(value) : value.trim(),
    );
    if ('error' in parsed) {
      ctx.addIssue({ code: 'custom', message: parsed.error });
      return z.NEVER;
    }
    return parsed.quantity;
  });

/** True when a quantity from quantitySchema is a whole number. */
export function isWholeQuantity(quantity: string): boolean {
  // The canonical form drops trailing fractional zeros, so a point means a fraction.
  return !quantity.includes('.');
}

/** Trimmed, at most 500 characters; empty, null or missing becomes null. */
export const movementCommentSchema = z
  .string()
  .trim()
  .max(500, 'Comment must be at most 500 characters')
  .nullish()
  .transform((comment) => comment || null);

/**
 * The body of a Movement request. Strict, so a client cannot set
 * `recordedAt`, `recordedBy` or the Stock level.
 */
export const recordMovementSchema = z.strictObject({
  quantity: quantitySchema,
  comment: movementCommentSchema,
});

/** A Movement to record: its canonical quantity and its comment or null. */
export type MovementRequest = z.infer<typeof recordMovementSchema>;

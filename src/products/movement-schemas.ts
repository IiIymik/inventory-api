import { z } from 'zod';

/** `numeric(12,3)`: at most 9 digits before the point and 3 after. */
const MAX_WHOLE_DIGITS = 9;
const MAX_DECIMALS = 3;
/** The largest quantity, and Stock level, that fits `numeric(12,3)`. */
export const MAX_QUANTITY = '999999999.999';
const DECIMAL = /^(\d+)(?:\.(\d+))?$/;
/**
 * The longest quantity text read at all, leading and trailing zeros
 * included. Checked before any regex runs, so a huge string cannot cost
 * more than this.
 */
const MAX_QUANTITY_LENGTH = 32;

/** The text without its trailing `0`s, in one linear pass. */
function trimTrailingZeros(text: string): string {
  let end = text.length;
  while (end > 0 && text[end - 1] === '0') end--;
  return text.slice(0, end);
}

/**
 * The canonical decimal string for a quantity, without leading zeros or
 * trailing fractional zeros (`" 02.50 "` → `"2.5"`), or the rule it breaks.
 */
function parseQuantity(text: string): { quantity: string } | { error: string } {
  if (text.length > MAX_QUANTITY_LENGTH) {
    return {
      error: `Quantity must be at most ${MAX_QUANTITY_LENGTH} characters`,
    };
  }
  if (text.startsWith('-')) return { error: 'Quantity must be greater than 0' };
  const match = DECIMAL.exec(text);
  if (!match) return { error: 'Quantity must be a decimal number' };
  const whole = match[1].replace(/^0+(?=\d)/, '');
  const fraction = trimTrailingZeros(match[2] ?? '');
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

/** The most Movements one page of history answers. */
export const MAX_HISTORY_LIMIT = 200;
/** How many Movements a page of history answers when `limit` is left out. */
export const DEFAULT_HISTORY_LIMIT = 50;

/**
 * A whole number from the query string, between `min` and `max`. Signs,
 * decimals, exponents, empty values and repeated parameters are refused.
 */
function queryInteger(name: string, min: number, max: number) {
  return z
    .string({ error: `${name} must be a whole number` })
    .regex(/^\d+$/, `${name} must be a whole number`)
    .transform(Number)
    .pipe(
      z
        .number()
        .min(min, `${name} must be at least ${min}`)
        .max(max, `${name} must be at most ${max}`),
    );
}

/**
 * The query of `GET /products/:id/movements`: `limit` 1–200 (default 50) and
 * `offset` from 0 (default 0), at most the largest number a JavaScript
 * number holds exactly. Strict, so a misspelt parameter is refused rather
 * than ignored.
 */
export const historyQuerySchema = z.strictObject({
  limit: queryInteger('Limit', 1, MAX_HISTORY_LIMIT).default(
    DEFAULT_HISTORY_LIMIT,
  ),
  offset: queryInteger('Offset', 0, Number.MAX_SAFE_INTEGER).default(0),
});

/** One page of a Product's history: how many Movements, after how many. */
export type HistoryPage = z.infer<typeof historyQuerySchema>;

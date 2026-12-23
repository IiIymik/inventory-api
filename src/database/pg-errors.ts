interface PgError extends Error {
  code?: unknown;
  constraint?: unknown;
}

/**
 * The first error with a Postgres error code in the chain the error starts,
 * since Drizzle wraps pg errors in `cause`.
 */
function findPgError(error: unknown): PgError | undefined {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    if ((e as PgError).code !== undefined) return e as PgError;
  }
  return undefined;
}

/** True for Postgres' unique violation (23505) of the named constraint or index. */
export function isUniqueViolation(error: unknown, constraint: string): boolean {
  const pgError = findPgError(error);
  return pgError?.code === '23505' && pgError.constraint === constraint;
}

/**
 * True for Postgres' numeric value out of range (22003): a value too large
 * for its `numeric(p,s)` column.
 */
export function isNumericOverflow(error: unknown): boolean {
  return findPgError(error)?.code === '22003';
}

/**
 * True for Postgres' foreign key violation (23503) of the named constraint:
 * here, deleting a row that another table's restrict reference still needs.
 */
export function isForeignKeyViolation(
  error: unknown,
  constraint: string,
): boolean {
  const pgError = findPgError(error);
  return pgError?.code === '23503' && pgError.constraint === constraint;
}

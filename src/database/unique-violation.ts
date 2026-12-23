/**
 * True when the error, or one it wraps (Drizzle wraps pg errors in `cause`),
 * is Postgres' unique violation (23505) of the named constraint or index.
 */
export function isUniqueViolation(error: unknown, constraint: string): boolean {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    const pgError = e as Error & { code?: unknown; constraint?: unknown };
    if (pgError.code === '23505') return pgError.constraint === constraint;
  }
  return false;
}

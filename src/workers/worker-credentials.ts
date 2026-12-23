import { z } from 'zod';

/** Usernames are case-insensitive: they are lowercased before use and storage. */
export function normaliseUsername(value: string): string {
  return value.toLowerCase();
}

export const usernameSchema = z
  .string()
  .transform(normaliseUsername)
  .pipe(
    z
      .string()
      .regex(
        /^[a-z0-9._-]{3,32}$/,
        'Username must be 3–32 characters of a-z, 0-9, ".", "_" or "-"',
      ),
  );

export const passwordSchema = z
  .string()
  .min(12, 'Password must be at least 12 characters')
  .max(128, 'Password must be at most 128 characters');

/** A Worker's username or password breaks the rules above. */
export class InvalidWorkerCredentialsError extends Error {}

function parse<T>(schema: z.ZodType<T, string>, value: string): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new InvalidWorkerCredentialsError(result.error.issues[0].message);
  }
  return result.data;
}

/** Returns the normalised (lowercase) username or throws. */
export function parseUsername(value: string): string {
  return parse(usernameSchema, value);
}

export function parsePassword(value: string): string {
  return parse(passwordSchema, value);
}

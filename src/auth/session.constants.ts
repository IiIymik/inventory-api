import type { CookieOptions, Request } from 'express';

/** Idle timeout: how long a Session survives without a request (GLOSSARY.md). */
export const IDLE_TIMEOUT_MS = 15 * 60 * 1000;

/** Absolute lifetime: the longest a Session lasts from login (GLOSSARY.md). */
export const ABSOLUTE_LIFETIME_MS = 8 * 60 * 60 * 1000;

export const SESSION_COOKIE = '__Host-session';

/** The Session ID the request presents in its cookie, if it has a usable one. */
export function presentedSessionId(req: Request): string | undefined {
  const sessionId: unknown = req.cookies?.[SESSION_COOKIE];
  return typeof sessionId === 'string' && sessionId !== ''
    ? sessionId
    : undefined;
}

/**
 * Attributes of the Session cookie. The __Host- prefix makes browsers require
 * Secure, Path=/ and no Domain. Secure in every environment (ADR-0003).
 */
export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  path: '/',
  maxAge: ABSOLUTE_LIFETIME_MS,
} as const satisfies CookieOptions;

/** Attributes that make the browser drop the Session cookie at once. */
export const CLEARED_SESSION_COOKIE_OPTIONS = {
  ...SESSION_COOKIE_OPTIONS,
  maxAge: 0,
} as const satisfies CookieOptions;

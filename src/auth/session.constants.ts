import type { CookieOptions } from 'express';

/** Absolute lifetime: the longest a Session lasts from login (GLOSSARY.md). */
export const ABSOLUTE_LIFETIME_MS = 8 * 60 * 60 * 1000;

export const SESSION_COOKIE = '__Host-session';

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

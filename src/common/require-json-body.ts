import { UnsupportedMediaTypeException } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/** Methods that never change state, so their requests may carry any body. */
const SAFE_METHODS = new Set(['GET', 'HEAD']);

/** True when the request carries a body: chunked, or a non-zero length. */
function hasBody(req: Request): boolean {
  if (req.headers['transfer-encoding'] !== undefined) return true;
  const length = Number(req.headers['content-length'] ?? 0);
  return length > 0;
}

/**
 * Answers `415` to a state-changing request whose body is not
 * `application/json`. A cross-site form cannot send JSON without a CORS
 * preflight, so this, with `SameSite=Lax`, stands in for a CSRF token
 * (ADR-0003). Requests without a body, such as `POST /auth/logout`, pass.
 */
export function requireJsonBody(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (
    SAFE_METHODS.has(req.method) ||
    !hasBody(req) ||
    req.is('application/json')
  ) {
    next();
    return;
  }
  const exception = new UnsupportedMediaTypeException();
  res.status(exception.getStatus()).json(exception.getResponse());
}

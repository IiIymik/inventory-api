import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  UnauthorizedException,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  CLEARED_SESSION_COOKIE_OPTIONS,
  SESSION_COOKIE,
} from './session.constants.js';

/**
 * Clears the Session cookie on a `401`, including one from SessionGuard, so
 * the client drops a dead Session ID. The response is otherwise unchanged.
 */
@Catch(UnauthorizedException)
export class ClearSessionCookieFilter implements ExceptionFilter {
  catch(exception: UnauthorizedException, host: ArgumentsHost): void {
    host
      .switchToHttp()
      .getResponse<Response>()
      .cookie(SESSION_COOKIE, '', CLEARED_SESSION_COOKIE_OPTIONS)
      .status(exception.getStatus())
      .json(exception.getResponse());
  }
}

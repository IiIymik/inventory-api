import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  type HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { presentedSessionId } from './session.constants.js';
import { SessionsService } from './sessions.service.js';

/**
 * Global filter for the `404` of a route that does not exist, where
 * SessionGuard never runs: without a valid Session it answers SessionGuard's
 * bare `401` instead, so an outsider cannot tell which routes exist. A `404`
 * thrown by a matched route is left as it is.
 */
@Catch(NotFoundException)
@Injectable()
export class UnknownRouteFilter implements ExceptionFilter {
  private readonly logger = new Logger(UnknownRouteFilter.name);

  constructor(private readonly sessions: SessionsService) {}

  // Nest does not await a filter, so this must never reject.
  async catch(
    exception: NotFoundException,
    host: ArgumentsHost,
  ): Promise<void> {
    const http = host.switchToHttp();
    const toSend = await this.exceptionToSend(
      exception,
      http.getRequest<Request>(),
    );
    http
      .getResponse<Response>()
      .status(toSend.getStatus())
      .json(toSend.getResponse());
  }

  private async exceptionToSend(
    exception: NotFoundException,
    req: Request,
  ): Promise<HttpException> {
    // Express sets req.route only once a route has matched. Nest mounts its
    // not-found handler with app.use, which leaves it unset; with a global
    // prefix it would mount it as a route instead, and this check would break.
    if (req.route !== undefined) return exception;
    try {
      return (await this.hasLiveSession(req))
        ? exception
        : new UnauthorizedException();
    } catch (error) {
      this.logger.error(error);
      return new InternalServerErrorException();
    }
  }

  private async hasLiveSession(req: Request): Promise<boolean> {
    const sessionId = presentedSessionId(req);
    if (!sessionId) return false;
    return (await this.sessions.findWorker(sessionId)) !== undefined;
  }
}

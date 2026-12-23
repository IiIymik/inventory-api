import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { IS_PUBLIC_KEY } from './public.decorator.js';
import { SESSION_COOKIE } from './session.constants.js';
import { SessionsService } from './sessions.service.js';

/**
 * Global guard: every handler needs a valid Session unless it is `@Public()`.
 * Attaches the Session's Worker to the request for `@CurrentWorker()`.
 * Answers a bare `401`, never saying why the Session was refused.
 */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(
      IS_PUBLIC_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const sessionId: unknown = request.cookies?.[SESSION_COOKIE];
    if (typeof sessionId !== 'string' || sessionId === '') {
      throw new UnauthorizedException();
    }
    const worker = await this.sessions.findWorker(sessionId);
    if (!worker) throw new UnauthorizedException();
    request.worker = worker;
    return true;
  }
}

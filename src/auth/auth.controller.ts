import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseFilters,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { type Worker, WorkersService } from '../workers/workers.service.js';
import { ClearSessionCookieFilter } from './clear-session-cookie.filter.js';
import { CurrentWorker } from './current-worker.decorator.js';
import { Public } from './public.decorator.js';
import {
  CLEARED_SESSION_COOKIE_OPTIONS,
  presentedSessionId,
  SESSION_COOKIE,
  SESSION_COOKIE_OPTIONS,
} from './session.constants.js';
import { SessionsService } from './sessions.service.js';

const loginSchema = z.object({
  username: z.string(),
  password: z.string(),
});

type LoginBody = z.infer<typeof loginSchema>;

@Controller('auth')
export class AuthController {
  constructor(
    private readonly workers: WorkersService,
    private readonly sessions: SessionsService,
  ) {}

  /**
   * `200 { id, username }` and a new Session cookie; `401` on bad credentials.
   * The Session named by the cookie sent, if any, is ended first, so a Session
   * ID planted before sign-in never becomes a signed-in one.
   */
  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginBody,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Worker> {
    const worker = await this.workers.verifyCredentials(
      body.username,
      body.password,
    );
    if (!worker) throw new UnauthorizedException('Invalid credentials');

    const previousSessionId = presentedSessionId(req);
    if (previousSessionId) await this.sessions.delete(previousSessionId);
    const sessionId = await this.sessions.create(worker.id);
    res.cookie(SESSION_COOKIE, sessionId, SESSION_COOKIE_OPTIONS);
    return worker;
  }

  /** `200 { id, username }` of the signed-in Worker. */
  @Get('me')
  me(@CurrentWorker() worker: Worker): Worker {
    return worker;
  }

  /**
   * `204`: deletes the current Session and clears its cookie. `401` without a
   * valid Session, still clearing the cookie.
   */
  @Post('logout')
  @HttpCode(204)
  @UseFilters(ClearSessionCookieFilter)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    // The guard has checked that this cookie names a Session.
    await this.sessions.delete(req.cookies[SESSION_COOKIE] as string);
    res.cookie(SESSION_COOKIE, '', CLEARED_SESSION_COOKIE_OPTIONS);
  }
}

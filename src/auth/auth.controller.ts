import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { type Worker, WorkersService } from '../workers/workers.service.js';
import { CurrentWorker } from './current-worker.decorator.js';
import { Public } from './public.decorator.js';
import { SESSION_COOKIE, SESSION_COOKIE_OPTIONS } from './session.constants.js';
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

  /** `200 { id, username }` and a new Session cookie; `401` on bad credentials. */
  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginBody,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Worker> {
    const worker = await this.workers.verifyCredentials(
      body.username,
      body.password,
    );
    if (!worker) throw new UnauthorizedException('Invalid credentials');

    const sessionId = await this.sessions.create(worker.id);
    res.cookie(SESSION_COOKIE, sessionId, SESSION_COOKIE_OPTIONS);
    return worker;
  }

  /** `200 { id, username }` of the signed-in Worker. */
  @Get('me')
  me(@CurrentWorker() worker: Worker): Worker {
    return worker;
  }
}

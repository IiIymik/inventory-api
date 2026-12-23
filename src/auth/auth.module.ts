import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { WorkersModule } from '../workers/workers.module.js';
import { AuthController } from './auth.controller.js';
import { SessionGuard } from './session.guard.js';
import { SessionsService } from './sessions.service.js';

@Module({
  imports: [WorkersModule],
  controllers: [AuthController],
  providers: [SessionsService, { provide: APP_GUARD, useClass: SessionGuard }],
})
export class AuthModule {}

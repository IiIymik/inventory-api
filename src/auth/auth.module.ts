import { Module } from '@nestjs/common';
import { WorkersModule } from '../workers/workers.module.js';
import { AuthController } from './auth.controller.js';
import { SessionsService } from './sessions.service.js';

@Module({
  imports: [WorkersModule],
  controllers: [AuthController],
  providers: [SessionsService],
})
export class AuthModule {}

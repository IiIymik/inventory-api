import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '../auth/public.decorator.js';
import { HealthService } from './health.service.js';

export interface HealthResponse {
  status: 'ok' | 'error';
  database: 'up' | 'down';
}

@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  /** 200 when the server and the database are up, 503 when the database is down. */
  @Public()
  @Get()
  async check(): Promise<HealthResponse> {
    if (await this.health.isDatabaseUp()) {
      return { status: 'ok', database: 'up' };
    }
    throw new ServiceUnavailableException({
      status: 'error',
      database: 'down',
    } satisfies HealthResponse);
  }
}

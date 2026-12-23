import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';

/**
 * Global setup shared by the bootstrap and the e2e tests, so the tests build
 * the app exactly like production.
 */
export function setupApp(app: INestApplication): void {
  app.use(cookieParser());
}

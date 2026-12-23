import type { INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import { requireJsonBody } from './common/require-json-body.js';

/**
 * Global setup shared by the bootstrap and the e2e tests, so the tests build
 * the app exactly like production.
 */
export function setupApp(app: INestApplication): void {
  app.use(requireJsonBody);
  app.use(cookieParser());
}

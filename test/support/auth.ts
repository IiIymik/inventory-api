import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createWorker } from './cli.js';

/** The password every test Worker is created with. */
export const PASSWORD = 'correct horse battery';

/** Creates a Worker through `pnpm worker:create`, failing loudly if it cannot. */
export async function createTestWorker(
  username: string,
  password = PASSWORD,
): Promise<void> {
  const created = await createWorker(username, password);
  if (created.code !== 0) {
    throw new Error(`worker:create ${username} failed: ${created.stderr}`);
  }
}

/**
 * Signs a Worker in through `POST /auth/login` and returns the `name=value`
 * pair of their Session cookie, ready for a `Cookie` header.
 */
export async function signIn(
  app: INestApplication<App>,
  username: string,
  password = PASSWORD,
): Promise<string> {
  const response = await request(app.getHttpServer())
    .post('/auth/login')
    .send({ username, password })
    .expect(200);
  const headers = ([] as string[]).concat(response.headers['set-cookie'] ?? []);
  const header = headers.find((h) => h.startsWith('__Host-session='));
  if (!header) throw new Error('POST /auth/login set no Session cookie');
  return header.split(';')[0];
}

export interface SignedInWorker {
  id: string;
  username: string;
  /** The `name=value` pair of the Worker's Session cookie. */
  cookie: string;
}

/**
 * Creates a Worker through `pnpm worker:create`, signs them in and returns
 * them with their Session cookie.
 */
export async function createSignedInWorker(
  app: INestApplication<App>,
  username: string,
  password = PASSWORD,
): Promise<SignedInWorker> {
  await createTestWorker(username, password);
  const cookie = await signIn(app, username, password);
  const me = await request(app.getHttpServer())
    .get('/auth/me')
    .set('Cookie', cookie)
    .expect(200);
  const { id } = me.body as { id: string };
  return { id, username, cookie };
}

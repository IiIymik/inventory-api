import type { INestApplication } from '@nestjs/common';
import type pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp } from './support/app.js';
import { createWorker } from './support/cli.js';
import { connectTestDb, truncateAll } from './support/db.js';

const PASSWORD = 'correct horse battery';

/**
 * Without a Session, a route that does not exist answers like a protected
 * one, so an outsider cannot map which routes exist.
 */
describe('Unknown routes (e2e)', () => {
  let app: INestApplication<App>;
  let db: pg.Pool;

  beforeAll(async () => {
    db = connectTestDb();
    await truncateAll(db);
    expect((await createWorker('anna', PASSWORD)).code).toBe(0);
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
    await truncateAll(db);
    await db.end();
  });

  /** Signs anna in and returns the `name=value` pair of her Session cookie. */
  async function signIn(): Promise<string> {
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ username: 'anna', password: PASSWORD })
      .expect(200);
    const headers = ([] as string[]).concat(
      response.headers['set-cookie'] ?? [],
    );
    const header = headers.find((h) => h.startsWith('__Host-session='));
    return header!.split(';')[0];
  }

  it.each([
    ['no cookie', undefined],
    ['a made-up Session ID', '__Host-session=' + 'A'.repeat(43)],
  ])('answers 401 with %s, giving no reason', async (_, cookie) => {
    const req = request(app.getHttpServer()).get('/nope');
    const response = await (cookie ? req.set('Cookie', cookie) : req);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ statusCode: 401, message: 'Unauthorized' });
  });

  it('answers 401 without a cookie to a known path with another method', async () => {
    const response = await request(app.getHttpServer()).get('/auth/logout');

    expect(response.status).toBe(401);
  });

  it('answers 404 with a valid Session', async () => {
    const cookie = await signIn();

    const response = await request(app.getHttpServer())
      .get('/nope')
      .set('Cookie', cookie);

    expect(response.status).toBe(404);
  });

  it('leaves GET /health public', async () => {
    await request(app.getHttpServer()).get('/health').expect(200);
  });
});

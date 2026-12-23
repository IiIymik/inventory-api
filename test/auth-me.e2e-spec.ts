import type { INestApplication } from '@nestjs/common';
import type pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp } from './support/app.js';
import { createSignedInWorker, signIn as signInAs } from './support/auth.js';
import { connectTestDb, truncateAll } from './support/db.js';

describe('GET /auth/me (e2e)', () => {
  let app: INestApplication<App>;
  let db: pg.Pool;
  let annaId: string;

  beforeAll(async () => {
    db = connectTestDb();
    await truncateAll(db);
    app = await createTestApp();
    annaId = (await createSignedInWorker(app, 'anna')).id;
  });

  afterAll(async () => {
    await app.close();
    await truncateAll(db);
    await db.end();
  });

  /** Signs anna in and returns the `name=value` pair of her Session cookie. */
  const signIn = () => signInAs(app, 'anna');

  function me(cookie?: string) {
    const req = request(app.getHttpServer()).get('/auth/me');
    return cookie ? req.set('Cookie', cookie) : req;
  }

  it('answers the signed-in Worker', async () => {
    const cookie = await signIn();

    const response = await me(cookie);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ id: annaId, username: 'anna' });
  });

  it('keeps every Session of a Worker working', async () => {
    const first = await signIn();
    const second = await signIn();

    expect((await me(first)).body).toEqual({ id: annaId, username: 'anna' });
    expect((await me(second)).body).toEqual({ id: annaId, username: 'anna' });
  });

  it.each([
    ['no cookie', undefined],
    ['a made-up Session ID', '__Host-session=' + 'A'.repeat(43)],
    ['an empty Session ID', '__Host-session='],
    ['a malformed Session ID', '__Host-session=not%20base64url!'],
    ['a JSON cookie value', '__Host-session=j%3A%7B%22a%22%3A1%7D'],
    ['a Session ID in another cookie', 'session=' + 'A'.repeat(43)],
  ])('answers 401 to %s, giving no reason', async (_, cookie) => {
    const response = await me(cookie);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      statusCode: 401,
      message: 'Unauthorized',
    });
  });
});

import type { INestApplication } from '@nestjs/common';
import type pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp } from './support/app.js';
import { createWorker } from './support/cli.js';
import { connectTestDb, truncateAll } from './support/db.js';

const PASSWORD = 'correct horse battery';

describe('GET /auth/me (e2e)', () => {
  let app: INestApplication<App>;
  let db: pg.Pool;
  let annaId: string;

  beforeAll(async () => {
    db = connectTestDb();
    await truncateAll(db);
    expect((await createWorker('anna', PASSWORD)).code).toBe(0);
    const { rows } = await db.query<{ id: string }>(
      `select id from workers where username = 'anna'`,
    );
    annaId = rows[0].id;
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

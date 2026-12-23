import type { INestApplication } from '@nestjs/common';
import type pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp } from './support/app.js';
import { createWorker } from './support/cli.js';
import { connectTestDb, truncateAll } from './support/db.js';

const PASSWORD = 'correct horse battery';

describe('POST /auth/logout (e2e)', () => {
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
    return sessionCookie(response.headers)!.split(';')[0];
  }

  /** The `Set-Cookie` header for the Session cookie, if the response has one. */
  function sessionCookie(headers: Record<string, unknown>): string | undefined {
    const all = ([] as string[]).concat(
      (headers['set-cookie'] as string[] | undefined) ?? [],
    );
    return all.find((h) => h.startsWith('__Host-session='));
  }

  function logout(cookie?: string) {
    const req = request(app.getHttpServer()).post('/auth/logout');
    return cookie ? req.set('Cookie', cookie) : req;
  }

  function me(cookie: string) {
    return request(app.getHttpServer()).get('/auth/me').set('Cookie', cookie);
  }

  /** Asserts the header clears the Session cookie with its usual attributes. */
  function expectCleared(header: string | undefined) {
    expect(header).toBeDefined();
    const [pair, ...attributes] = header!.split(/;\s*/);
    expect(pair).toBe('__Host-session=');
    expect(attributes).toEqual(
      expect.arrayContaining([
        'Max-Age=0',
        'Path=/',
        'Secure',
        'HttpOnly',
        'SameSite=Lax',
      ]),
    );
  }

  it('answers 204 and clears the Session cookie', async () => {
    const cookie = await signIn();

    const response = await logout(cookie);

    expect(response.status).toBe(204);
    expectCleared(sessionCookie(response.headers));
  });

  it('needs no body or Content-Type, despite JSON-only writes', async () => {
    const cookie = await signIn();

    const response = await logout(cookie);

    expect(response.request.getHeader('Content-Type')).toBeUndefined();
    expect(response.status).toBe(204);
  });

  it('ends the Session at once, deleting its row', async () => {
    const { rows: before } = await db.query(
      'select id_hash from sessions order by id_hash',
    );
    const cookie = await signIn();
    const { rows: during } = await db.query(
      'select id_hash from sessions order by id_hash',
    );

    await logout(cookie).expect(204);

    expect((await me(cookie)).status).toBe(401);
    const { rows: after } = await db.query(
      'select id_hash from sessions order by id_hash',
    );
    expect(during).toHaveLength(before.length + 1);
    expect(after).toEqual(before);
  });

  it("keeps the Worker's other Sessions alive", async () => {
    const leaving = await signIn();
    const staying = await signIn();

    await logout(leaving).expect(204);

    expect((await me(staying)).status).toBe(200);
  });

  it('answers 401 to a Session that already signed out, clearing it again', async () => {
    const cookie = await signIn();
    await logout(cookie).expect(204);

    const response = await logout(cookie);

    expect(response.status).toBe(401);
    expectCleared(sessionCookie(response.headers));
  });

  it.each([
    ['no cookie', undefined],
    ['a made-up Session ID', '__Host-session=' + 'A'.repeat(43)],
    ['an empty Session ID', '__Host-session='],
  ])('answers 401 to %s and still clears the cookie', async (_, cookie) => {
    const response = await logout(cookie);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      statusCode: 401,
      message: 'Unauthorized',
    });
    expectCleared(sessionCookie(response.headers));
  });
});

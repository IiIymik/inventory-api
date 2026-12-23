import { createHash } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { verify } from '@node-rs/argon2';
import type pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp } from './support/app.js';
import { createWorker } from './support/cli.js';
import { connectTestDb, truncateAll } from './support/db.js';

// The real verify, wrapped so a test can see what the app verified against.
vi.mock('@node-rs/argon2', async (importOriginal) => {
  const original = await importOriginal<typeof import('@node-rs/argon2')>();
  return { ...original, verify: vi.fn(original.verify) };
});

const PASSWORD = 'correct horse battery';
const INVALID_CREDENTIALS = {
  statusCode: 401,
  message: 'Invalid credentials',
  error: 'Unauthorized',
};

/** Splits a Set-Cookie header into its value and its attributes, lowercased names. */
function parseSetCookie(header: string) {
  const [pair, ...attributes] = header.split(';').map((part) => part.trim());
  const [name, value] = pair.split(/=(.*)/s);
  return {
    name,
    value,
    attributes: new Map(
      attributes.map((attribute) => {
        const [key, attrValue = ''] = attribute.split(/=(.*)/s);
        return [key.toLowerCase(), attrValue];
      }),
    ),
  };
}

function sessionCookie(response: request.Response) {
  const headers = ([] as string[]).concat(response.headers['set-cookie'] ?? []);
  const header = headers.find((h) => h.startsWith('__Host-session='));
  return header ? parseSetCookie(header) : undefined;
}

describe('POST /auth/login (e2e)', () => {
  let app: INestApplication<App>;
  let db: pg.Pool;
  let annaId: string;

  beforeAll(async () => {
    db = connectTestDb();
    await truncateAll(db);
    const created = await createWorker('anna', PASSWORD);
    expect(created.code).toBe(0);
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

  beforeEach(async () => {
    await db.query('truncate table sessions');
  });

  function login(body: object | string) {
    const req = request(app.getHttpServer()).post('/auth/login');
    return typeof body === 'string'
      ? req.set('Content-Type', 'application/json').send(body)
      : req.send(body);
  }

  it('signs the Worker in, matching the username in any case', async () => {
    const response = await login({ username: 'Anna', password: PASSWORD });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ id: annaId, username: 'anna' });
  });

  it('sets the __Host-session cookie with the required attributes', async () => {
    const response = await login({ username: 'anna', password: PASSWORD });

    const cookie = sessionCookie(response);
    expect(cookie?.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(cookie?.attributes.has('httponly')).toBe(true);
    expect(cookie?.attributes.has('secure')).toBe(true);
    expect(cookie?.attributes.get('samesite')).toBe('Lax');
    expect(cookie?.attributes.get('path')).toBe('/');
    expect(cookie?.attributes.get('max-age')).toBe('28800');
    expect(cookie?.attributes.has('domain')).toBe(false);
  });

  it('stores only the SHA-256 of the Session ID', async () => {
    const response = await login({ username: 'anna', password: PASSWORD });

    const sessionId = sessionCookie(response)!.value;
    const { rows } = await db.query<{ id_hash: string; worker_id: string }>(
      'select id_hash, worker_id from sessions',
    );
    const expectedHash = createHash('sha256').update(sessionId).digest('hex');
    expect(rows).toEqual([{ id_hash: expectedHash, worker_id: annaId }]);
    expect(rows[0].id_hash).not.toContain(sessionId);
  });

  it('gives each sign-in a new Session ID', async () => {
    const first = await login({ username: 'anna', password: PASSWORD });
    const second = await login({ username: 'anna', password: PASSWORD });

    expect(sessionCookie(first)!.value).not.toBe(sessionCookie(second)!.value);
  });

  it('ends the Session it was sent, issuing a new one (no Session fixation)', async () => {
    const first = await login({ username: 'anna', password: PASSWORD });
    const cookieA = `__Host-session=${sessionCookie(first)!.value}`;

    const second = await request(app.getHttpServer())
      .post('/auth/login')
      .set('Cookie', cookieA)
      .send({ username: 'anna', password: PASSWORD });

    expect(second.status).toBe(200);
    const cookieB = `__Host-session=${sessionCookie(second)!.value}`;
    expect(cookieB).not.toBe(cookieA);
    const me = (cookie: string) =>
      request(app.getHttpServer()).get('/auth/me').set('Cookie', cookie);
    expect((await me(cookieA)).status).toBe(401);
    expect((await me(cookieB)).status).toBe(200);
  });

  it.each([
    ['a wrong password', { username: 'anna', password: 'wrong password!' }],
    ['an unknown username', { username: 'boris', password: PASSWORD }],
  ])('answers 401 to %s, without a Session', async (_, body) => {
    const response = await login(body);

    expect(response.status).toBe(401);
    expect(response.body).toEqual(INVALID_CREDENTIALS);
    expect(sessionCookie(response)).toBeUndefined();
    const { rows } = await db.query('select * from sessions');
    expect(rows).toEqual([]);
  });

  it('spends a password verification on an unknown username too', async () => {
    // Verifying against a dummy hash makes an unknown username cost as much as
    // a wrong password, so the response time does not tell whether it exists.
    const { rows } = await db.query<{ password_hash: string }>(
      `select password_hash from workers where username = 'anna'`,
    );
    const annaHash = rows[0].password_hash;
    const verifySpy = vi.mocked(verify);

    verifySpy.mockClear();
    await login({ username: 'anna', password: 'nope' }).expect(401);
    expect(verifySpy).toHaveBeenCalledExactlyOnceWith(annaHash, 'nope');

    verifySpy.mockClear();
    await login({ username: 'boris', password: 'nope' }).expect(401);
    expect(verifySpy).toHaveBeenCalledOnce();
    const [dummyHash, password] = verifySpy.mock.calls[0];
    expect(password).toBe('nope');
    expect(dummyHash).toMatch(/^\$argon2id\$/);
    expect(dummyHash).not.toBe(annaHash);
  });

  it.each([
    ['application/x-www-form-urlencoded', `username=anna&password=${PASSWORD}`],
    ['text/plain', JSON.stringify({ username: 'anna', password: PASSWORD })],
  ])(
    'answers 415 to a %s body, without a Session (ADR-0003)',
    async (type, body) => {
      const response = await request(app.getHttpServer())
        .post('/auth/login')
        .set('Content-Type', type)
        .send(body);

      expect(response.status).toBe(415);
      expect(sessionCookie(response)).toBeUndefined();
    },
  );

  it.each([
    ['no body', undefined],
    ['an empty object', {}],
    ['no password', { username: 'anna' }],
    ['no username', { password: PASSWORD }],
    ['a non-string password', { username: 'anna', password: 123 }],
    ['an array', [{ username: 'anna', password: PASSWORD }]],
    ['invalid JSON', '{"username": "anna",'],
  ])('answers 400 to %s', async (_, body) => {
    const response =
      body === undefined
        ? await request(app.getHttpServer()).post('/auth/login')
        : await login(body);

    expect(response.status).toBe(400);
    expect(sessionCookie(response)).toBeUndefined();
  });
});

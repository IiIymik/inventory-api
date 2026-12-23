import { createHash } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type pg from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createTestApp } from './support/app.js';
import { createWorker } from './support/cli.js';
import { connectTestDb, truncateAll } from './support/db.js';

const PASSWORD = 'correct horse battery';

describe('Session expiry (e2e)', () => {
  let app: INestApplication<App>;
  let db: pg.Pool;

  beforeAll(async () => {
    db = connectTestDb();
    await truncateAll(db);
    expect((await createWorker('anna', PASSWORD)).code).toBe(0);
    expect((await createWorker('boris', PASSWORD)).code).toBe(0);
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

  interface SignedIn {
    /** The `name=value` pair of the Session cookie. */
    cookie: string;
    /** The Session's key in `sessions`. */
    idHash: string;
  }

  async function signIn(username = 'anna'): Promise<SignedIn> {
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ username, password: PASSWORD })
      .expect(200);
    const headers = ([] as string[]).concat(
      response.headers['set-cookie'] ?? [],
    );
    const cookie = headers
      .find((h) => h.startsWith('__Host-session='))!
      .split(';')[0];
    const sessionId = cookie.slice('__Host-session='.length);
    const idHash = createHash('sha256').update(sessionId).digest('hex');
    return { cookie, idHash };
  }

  function me(cookie: string) {
    return request(app.getHttpServer()).get('/auth/me').set('Cookie', cookie);
  }

  /** Moves a Session's timestamps into the past, by a Postgres interval. */
  async function age(
    idHash: string,
    column: 'last_seen_at' | 'created_at',
    interval: string,
  ): Promise<void> {
    await db.query(
      `update sessions set ${column} = now() - $2::interval where id_hash = $1`,
      [idHash, interval],
    );
  }

  /** How long ago the Session was last seen, in seconds; undefined if gone. */
  async function secondsSinceLastSeen(
    idHash: string,
  ): Promise<number | undefined> {
    const { rows } = await db.query<{ seconds: number }>(
      `select extract(epoch from now() - last_seen_at)::float as seconds
         from sessions where id_hash = $1`,
      [idHash],
    );
    return rows[0]?.seconds;
  }

  it('keeps a Session last seen 14 minutes ago and refreshes it', async () => {
    const session = await signIn();
    await age(session.idHash, 'last_seen_at', '14 minutes');

    expect((await me(session.cookie)).status).toBe(200);

    expect(await secondsSinceLastSeen(session.idHash)).toBeLessThan(5);
  });

  it('ends a Session last seen 16 minutes ago, deleting its row', async () => {
    const session = await signIn();
    await age(session.idHash, 'last_seen_at', '16 minutes');

    const response = await me(session.cookie);

    expect(response.status).toBe(401);
    expect(response.body).toEqual({ statusCode: 401, message: 'Unauthorized' });
    expect(await secondsSinceLastSeen(session.idHash)).toBeUndefined();
  });

  it('keeps a Session alive while requests come within 15 minutes of each other', async () => {
    const session = await signIn();

    for (let i = 0; i < 3; i++) {
      await age(session.idHash, 'last_seen_at', '10 minutes');
      expect((await me(session.cookie)).status).toBe(200);
    }
  });

  it('ends a Session created 8 hours and 1 minute ago, however fresh', async () => {
    const session = await signIn();
    await age(session.idHash, 'created_at', '8 hours 1 minute');

    const response = await me(session.cookie);

    expect(response.status).toBe(401);
    expect(await secondsSinceLastSeen(session.idHash)).toBeUndefined();
  });

  it('deletes the expired Sessions of every Worker at each login', async () => {
    const idle = await signIn('boris');
    await age(idle.idHash, 'last_seen_at', '16 minutes');
    const old = await signIn('anna');
    await age(old.idHash, 'created_at', '8 hours 1 minute');
    const live = await signIn('boris');
    await age(live.idHash, 'last_seen_at', '14 minutes');

    const fresh = await signIn('anna');

    const { rows } = await db.query<{ id_hash: string }>(
      'select id_hash from sessions',
    );
    expect(rows.map((r) => r.id_hash).sort()).toEqual(
      [live.idHash, fresh.idHash].sort(),
    );
  });

  describe('with the application clock 9 hours ahead', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('still judges expiry by the database clock', async () => {
      const session = await signIn();
      await age(session.idHash, 'last_seen_at', '14 minutes');
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(Date.now() + 9 * 60 * 60 * 1000);

      expect((await me(session.cookie)).status).toBe(200);
      expect(await secondsSinceLastSeen(session.idHash)).toBeLessThan(5);
    });
  });
});

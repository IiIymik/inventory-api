import type pg from 'pg';
import { createWorker } from './support/cli.js';
import { connectTestDb, truncateAll } from './support/db.js';

const PASSWORD = 'correct horse battery';

describe('pnpm worker:create (e2e)', () => {
  let db: pg.Pool;

  beforeAll(() => {
    db = connectTestDb();
  });

  afterAll(async () => {
    await db.end();
  });

  beforeEach(async () => {
    await truncateAll(db);
  });

  it('creates a Worker with the password read from stdin', async () => {
    const result = await createWorker('anna', PASSWORD);

    expect(result).toMatchObject({ code: 0, stderr: '' });
    expect(result.stdout).toContain('Created Worker anna');
    const { rows } = await db.query('select username from workers');
    expect(rows).toEqual([{ username: 'anna' }]);
  });

  it.each(['anna', 'Anna'])(
    'refuses a username that is taken, given as %s',
    async (again) => {
      await createWorker('anna', PASSWORD);

      const result = await createWorker(again, PASSWORD);

      expect(result.code).not.toBe(0);
      expect(result.stderr).toContain('Username "anna" is taken');
      const { rows } = await db.query('select username from workers');
      expect(rows).toEqual([{ username: 'anna' }]);
    },
  );

  it.each([
    ['too short', 'an'],
    ['too long', 'a'.repeat(33)],
    ['a space', 'anna smith'],
    ['a character outside a-z 0-9 . _ -', 'anna@shop'],
  ])('refuses a username with %s', async (_, username) => {
    const result = await createWorker(username, PASSWORD);

    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain('Username must be 3–32 characters');
    const { rows } = await db.query('select * from workers');
    expect(rows).toEqual([]);
  });

  it('accepts a username of 3 to 32 characters with . _ and -', async () => {
    const username = 'a.b_c-' + '9'.repeat(26);

    const result = await createWorker(username, PASSWORD);

    expect(result.code).toBe(0);
  });

  it.each([
    ['shorter than 12', 'x'.repeat(11), 'at least 12'],
    ['longer than 128', 'x'.repeat(129), 'at most 128'],
  ])('refuses a password %s characters', async (_, password, message) => {
    const result = await createWorker('anna', password);

    expect(result.code).not.toBe(0);
    expect(result.stderr).toContain(message);
    const { rows } = await db.query('select * from workers');
    expect(rows).toEqual([]);
  });

  it.each([12, 128])('accepts a password of %i characters', async (length) => {
    const result = await createWorker('anna', 'x'.repeat(length));

    expect(result.code).toBe(0);
  });

  it('stores an argon2id hash, never the password', async () => {
    await createWorker('anna', PASSWORD);

    const { rows } = await db.query<{ password_hash: string }>(
      'select password_hash from workers',
    );
    expect(rows[0].password_hash).toMatch(/^\$argon2id\$/);
    expect(rows[0].password_hash).not.toContain(PASSWORD);
  });
});

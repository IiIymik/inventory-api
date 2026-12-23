import pg from 'pg';

/** A direct connection to the test database, for setup and checks only. */
export function connectTestDb(): pg.Pool {
  return new pg.Pool({ connectionString: process.env.DATABASE_URL });
}

export async function truncateAll(db: pg.Pool): Promise<void> {
  await db.query(
    'truncate table movements, sessions, workers, products cascade',
  );
}

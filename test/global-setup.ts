import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadEnv } from 'vite';

/** Applies the SQL migrations in ./drizzle to the test database before the e2e run. */
export default async function setup() {
  const { DATABASE_URL } = loadEnv('test', process.cwd(), '');
  const db = drizzle({ connection: DATABASE_URL });
  try {
    await migrate(db, { migrationsFolder: './drizzle' });
  } finally {
    await db.$client.end();
  }
}

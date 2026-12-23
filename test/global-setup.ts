import { execSync } from 'node:child_process';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadEnv } from 'vite';

/**
 * Before the e2e run: builds the app, because the tests drive
 * `pnpm worker:create` (which runs from dist/), and applies the SQL
 * migrations in ./drizzle to the test database.
 */
export default async function setup() {
  execSync('pnpm --silent build', { stdio: 'inherit' });

  const { DATABASE_URL } = loadEnv('test', process.cwd(), '');
  const db = drizzle({ connection: DATABASE_URL });
  try {
    await migrate(db, { migrationsFolder: './drizzle' });
  } finally {
    await db.$client.end();
  }
}

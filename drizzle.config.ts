import { defineConfig } from 'drizzle-kit';

// Local runs read .env; in CI the variables come from the environment.
try {
  process.loadEnvFile('.env');
} catch {
  // no .env file
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/schema.ts',
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_URL! },
});

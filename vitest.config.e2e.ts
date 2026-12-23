import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    // .env.test, overridden by variables already set in the environment (as in CI).
    env: loadEnv('test', process.cwd(), ''),
    globalSetup: ['./test/global-setup.ts'],
  },
});

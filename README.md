# inventory-api

Inventory API for a small shop. This is the project skeleton: configuration, database connection, migrations, tests and a health check. There are no business endpoints yet.

Stack: TypeScript, NestJS 12, Drizzle ORM, PostgreSQL 16. See [docs/adr](docs/adr) for the decisions behind it.

## Requirements

- Node.js 24 LTS (see `.nvmrc`)
- pnpm 10 (`corepack enable` picks the version from `package.json`)
- PostgreSQL 16

## Setup

1. Install dependencies:

   ```bash
   pnpm install
   ```

2. Start PostgreSQL and create the development and test databases. With Homebrew on macOS:

   ```bash
   brew install postgresql@16
   brew services start postgresql@16
   createdb inventory
   createdb inventory_test
   ```

   Homebrew's PostgreSQL lets your macOS user connect without a password.

3. Create your `.env` and adjust it if your database differs:

   ```bash
   cp .env.example .env
   ```

4. Apply migrations:

   ```bash
   pnpm db:migrate
   ```

5. Start the server and check it:

   ```bash
   pnpm start:dev
   curl http://localhost:3000/health
   ```

## Configuration

Environment variables, validated at startup. The app refuses to boot if one is missing or invalid. Variables already set in the environment win over `.env`.

| Variable       | Default | Description                  |
| -------------- | ------- | ---------------------------- |
| `PORT`         | `3000`  | HTTP port                    |
| `DATABASE_URL` | none    | PostgreSQL connection string |

`.env` is ignored by git. `.env.test` is committed and points the e2e tests at `inventory_test`.

## Scripts

| Script             | What it does                                              |
| ------------------ | --------------------------------------------------------- |
| `pnpm start:dev`   | Run the server in watch mode                              |
| `pnpm build`       | Compile to `dist/`                                        |
| `pnpm start:prod`  | Run the compiled server                                   |
| `pnpm test`        | Unit tests (`src/**/*.spec.ts`), no database needed       |
| `pnpm test:e2e`    | E2E tests (`test/*.e2e-spec.ts`) against `inventory_test` |
| `pnpm lint`        | oxlint                                                    |
| `pnpm format`      | Prettier                                                  |
| `pnpm db:generate` | Generate a SQL migration from `src/database/schema.ts`    |
| `pnpm db:migrate`  | Apply pending migrations                                  |

The e2e tests apply migrations to the test database before they run.

## Health check

`GET /health` checks the server and the database connection:

- `200 {"status":"ok","database":"up"}` when the database answers
- `503 {"status":"error","database":"down"}` when it does not

## Project structure

```
src/
  main.ts              bootstrap, shutdown hooks
  app.module.ts        root module
  config/env.ts        environment schema (zod)
  database/            Drizzle registration, schema, Database type
  health/              GET /health
test/                  e2e tests and their global setup
drizzle/               generated SQL migrations
docs/adr/              architecture decision records
```

Each business area will get its own module under `src/<feature>/`.

## CI

GitHub Actions (`.github/workflows/ci.yml`) runs lint, build, unit and e2e tests against a `postgres:16` service on every push and pull request.

# 0002. SQL migrations via drizzle-kit generate and migrate

- Status: accepted
- Date: 2026-12-23

## Context

Drizzle can change the database schema in two ways: `drizzle-kit push` syncs the database to the TypeScript schema directly, and `drizzle-kit generate` writes SQL migration files that `drizzle-kit migrate` applies.

## Decision

We use `generate` and `migrate` only, never `push`.

- Table definitions live in `src/database/schema.ts`.
- After a schema change, run `pnpm db:generate` and commit the generated SQL in `drizzle/`. Read the SQL before committing it.
- `pnpm db:migrate` applies pending migrations. The app does not migrate on startup.
- The e2e tests apply the migrations to the test database in their global setup, so the migration path is exercised on every test run.

## Consequences

- Every schema change is reviewable SQL in git, and every environment reaches the same schema the same way.
- Renames and data changes can be hand-edited in the generated SQL before they ship.
- Applying migrations is an explicit step of setup and deployment.

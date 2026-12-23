# 0001. NestJS, Drizzle and PostgreSQL

- Status: accepted
- Date: 2026-12-23

## Context

We are building an inventory API for a small shop from scratch. We need a typed HTTP framework, a database we can rely on for transactional stock records, and a data access layer that keeps SQL visible.

## Decision

- **TypeScript** on **Node.js 24 LTS**, managed with **pnpm**.
- **NestJS 12** as the HTTP framework, keeping the `nest new` defaults: ESM, Vitest for tests, oxlint and Prettier for linting and formatting.
- **PostgreSQL 16** as the database. Locally it runs from Homebrew, not Docker; CI uses the `postgres:16` service container.
- **Drizzle ORM** with the `pg` (node-postgres) driver, registered through the first-party **`@nestjs/drizzle`** module and injected with `@InjectDrizzle()`.
- Configuration comes from environment variables, read by `@nestjs/config` and validated with **zod** at startup.

## Consequences

- Drizzle keeps queries close to SQL and its schema in TypeScript, so types flow from the table definitions to the services.
- `@nestjs/drizzle` owns the client lifecycle: the pg pool is closed on application shutdown.
- Everyone needs a local PostgreSQL 16; the README describes the setup.
- Drizzle v1 is still a release candidate (`1.0.0-rc`); we pin the exact version and upgrade deliberately.

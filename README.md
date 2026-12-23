# inventory-api

Inventory API for a small shop. So far it has configuration, database connection, migrations, tests, a health check, and Worker sign-in and sign-out. There are no inventory endpoints yet.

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

| Script                          | What it does                                              |
| ------------------------------- | --------------------------------------------------------- |
| `pnpm start:dev`                | Run the server in watch mode                              |
| `pnpm build`                    | Compile to `dist/`                                        |
| `pnpm start:prod`               | Run the compiled server                                   |
| `pnpm test`                     | Unit tests (`src/**/*.spec.ts`), no database needed       |
| `pnpm test:e2e`                 | E2E tests (`test/*.e2e-spec.ts`) against `inventory_test` |
| `pnpm lint`                     | oxlint                                                    |
| `pnpm format`                   | Prettier                                                  |
| `pnpm db:generate`              | Generate a SQL migration from `src/database/schema.ts`    |
| `pnpm db:migrate`               | Apply pending migrations                                  |
| `pnpm worker:create <username>` | Create a Worker (run `pnpm build` first)                  |

The e2e tests build the app and apply migrations to the test database before they run.

## Health check

`GET /health` checks the server and the database connection:

- `200 {"status":"ok","database":"up"}` when the database answers
- `503 {"status":"error","database":"down"}` when it does not

## Authentication

Workers sign in with a username and password and get a Session in a cookie. See [GLOSSARY.md](GLOSSARY.md) and [ADR 0003](docs/adr/0003-server-side-sessions.md).

### Creating a Worker

There is no registration endpoint. Create Workers from the server console. The command runs the compiled code, so build first:

```bash
pnpm build
pnpm worker:create anna
```

It asks for the password twice without echoing it. When stdin is not a terminal, it reads the password from stdin, so you can script it:

```bash
printf '%s\n' "$PASSWORD" | pnpm worker:create anna
```

Rules, with a message and a non-zero exit code when one is broken:

- The username is lowercased and must be 3–32 characters of `a-z`, `0-9`, `.`, `_`, `-`. It must not be taken in any letter case.
- The password must be 12–128 characters. It is stored only as an argon2id hash.

### Signing in

```bash
curl -c cookies.txt -X POST http://localhost:3000/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"anna","password":"…"}'
```

- `200 {"id":"…","username":"anna"}` and a `__Host-session` cookie (`HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, `Max-Age=28800`). The username matches in any letter case.
- `401 {"statusCode":401,"message":"Invalid credentials","error":"Unauthorized"}` for an unknown username or a wrong password.
- `400` for a missing or malformed body.
- `415` for a body that is not `application/json`.

The cookie is `Secure`; curl and browsers still accept it on `http://localhost`. The database stores only the SHA-256 of the Session ID.

Signing in always issues a new Session ID. If the request carries a Session cookie, that Session is deleted first, so an ID planted before sign-in never becomes a signed-in one. An unknown username still costs a password verification, so the response time does not reveal whether the username exists.

### Who am I

Every endpoint needs a valid Session except the ones marked `@Public()`: today `GET /health` and `POST /auth/login`. Send the cookie saved at sign-in:

```bash
curl -b cookies.txt http://localhost:3000/auth/me
```

- `200 {"id":"…","username":"anna"}` for the signed-in Worker.
- `401 {"statusCode":401,"message":"Unauthorized"}` without a cookie, with an unknown Session ID or with an expired Session, on this and every other protected endpoint. The answer never says why.

A Session expires 15 minutes after the Worker's last request (Idle timeout) or 8 hours after sign-in (Absolute lifetime), whichever comes first; the Worker then signs in again. Every successful protected request restarts the Idle timeout. An expired Session is deleted when a request presents it, and every sign-in deletes all expired Sessions.

Each sign-in starts its own Session, so a Worker can be signed in from several places at once.

A route that does not exist answers the same `401` without a valid Session, and `404` only with one, so an outsider cannot map which routes exist.

In a handler, `@CurrentWorker()` gives the signed-in Worker.

### Signing out

```bash
curl -b cookies.txt -c cookies.txt -X POST http://localhost:3000/auth/logout
```

- `204` and a `Set-Cookie` that clears `__Host-session` (`Max-Age=0`, same attributes). The Session is deleted, so its ID stops working at once. The Worker's other Sessions stay alive.
- `401 {"statusCode":401,"message":"Unauthorized"}` without a valid Session. The cookie is still cleared, so the client drops a dead ID.

### JSON-only writes

Every request other than `GET` or `HEAD` that carries a body must send it as `application/json`; anything else answers `415 {"statusCode":415,"message":"Unsupported Media Type"}`. A cross-site form cannot send JSON without a CORS preflight, which, with `SameSite=Lax`, is why there is no CSRF token (ADR 0003). Requests without a body, such as `POST /auth/logout`, need no `Content-Type`.

## Project structure

```
src/
  main.ts              bootstrap, shutdown hooks
  app.module.ts        root module
  config/env.ts        environment schema (zod)
  database/            Drizzle registration, schema, Database type
  health/              GET /health
  workers/             Worker table access, username and password rules
  auth/                Sessions, login, logout, GET /auth/me, the global Session guard,
                       @Public(), @CurrentWorker(), the unknown-route filter
  common/              zod validation pipe, the JSON-only body check
  setup-app.ts         global app setup shared by main.ts and the e2e tests
  cli/                 pnpm worker:create
test/                  e2e tests, their helpers and global setup
drizzle/               generated SQL migrations
docs/adr/              architecture decision records
```

Each business area will get its own module under `src/<feature>/`.

## CI

GitHub Actions (`.github/workflows/ci.yml`) runs lint, build, unit and e2e tests against a `postgres:16` service on every push and pull request.

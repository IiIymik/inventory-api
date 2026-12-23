# inventory-api

Inventory API for a small shop. So far it has configuration, database connection, migrations, tests, a health check, Worker sign-in and sign-out, the Product catalogue, Receipts, Write-offs and Movement history.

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

## Products

The catalogue of Products the shop keeps, each with its Stock level. Terms come from the Stock section of [GLOSSARY.md](GLOSSARY.md); [ADR 0004](docs/adr/0004-stock-level-stored-with-the-product.md) explains why the Product carries its Stock level. Every endpoint needs a Session, and writes are [JSON-only](#json-only-writes).

A Product looks like this:

```json
{
  "id": "6f1c…",
  "name": "Hex bolt M8",
  "sku": "HB-M8",
  "unit": "pcs",
  "stockLevel": "0.000",
  "createdAt": "2026-12-23T18:00:00.000Z"
}
```

`stockLevel` is a decimal string with three decimals, so no rounding creeps in. It starts at `"0.000"` and only [Movements](#movements) change it; nothing in a request body sets it.

Rules for the fields:

- `name`: trimmed, 1–200 characters. Names need not be unique.
- `sku`: trimmed, 1–64 characters of `A–Z`, `a–z`, `0–9`, `-`, `_`, `.`. Stored in the letter case typed, unique regardless of case: `ab-1` is taken once `AB-1` exists.
- `unit`: one of `pcs`, `kg`, `l`, `m`. A new Unit needs a migration.

Once a Product has its first [Movement](#movements), its SKU and Unit are fixed and it cannot be deleted, so its history keeps meaning what it meant. Its name can still change. Until then everything stays editable, so set-up mistakes are cheap to fix. Sending the current SKU or Unit unchanged is not a change; a new letter case of the SKU is.

### Endpoints

| Request                                        | Answer                                           |
| ---------------------------------------------- | ------------------------------------------------ |
| `POST /products` `{ name, sku, unit }`         | `201` the new Product                            |
| `GET /products`                                | `200` every Product, sorted by SKU ignoring case |
| `GET /products/:id`                            | `200` the Product                                |
| `PATCH /products/:id` `{ name?, sku?, unit? }` | `200` the Product with the fields given changed  |
| `DELETE /products/:id`                         | `204`                                            |

```bash
curl -b cookies.txt -X POST http://localhost:3000/products \
  -H 'Content-Type: application/json' \
  -d '{"name":"Hex bolt M8","sku":"HB-M8","unit":"pcs"}'
```

The list is not paginated and includes Products with zero stock.

### Errors

- `400` with a `message` array naming each bad field, e.g. `["sku: SKU must be 1–64 characters of …"]`. Unknown fields, `stockLevel` among them, are refused too.
- `404 {"statusCode":404,"message":"Product not found","error":"Not Found"}` for an unknown id, and for a malformed one.
- `409 {"statusCode":409,"code":"sku_taken","message":"SKU \"ab-1\" is taken"}` when another Product has the SKU in any letter case, on create or edit.
- `409 {"statusCode":409,"code":"product_has_movements","message":"The Product has Movements, so its SKU and Unit are fixed and it cannot be deleted"}` for a `PATCH` that changes the SKU or Unit, or a `DELETE`, of a Product with a Movement. A refused `PATCH` changes nothing, not even a `name` sent with it.
- `401` without a valid Session, `415` for a body that is not `application/json`.

## Movements

A Movement records a change to one Product's Stock level, made by the signed-in Worker. It is either a Receipt, which brings stock in, or a Write-off, which takes it out. Movements are append-only: there is no endpoint to edit or delete one. A mistake is fixed by a Correction, a Movement the other way: a Write-off for a Receipt recorded in excess, or a Receipt for a Write-off recorded in excess. Both stay in the history. Every endpoint needs a Session, and writes are [JSON-only](#json-only-writes).

A Movement looks like this:

```json
{
  "id": "0b7e…",
  "kind": "receipt",
  "quantity": "2.500",
  "stockLevelAfter": "2.500",
  "comment": "Invoice 2026-114",
  "recordedAt": "2026-12-23T18:30:00.000Z",
  "recordedBy": { "id": "…", "username": "anna" }
}
```

`kind` is `"receipt"` or `"write-off"`. `stockLevelAfter` is the Product's Stock level once the Movement is recorded. `recordedAt` is the database's clock; a request cannot set it. The Stock level update and the Movement are written in one transaction ([ADR 0004](docs/adr/0004-stock-level-stored-with-the-product.md)).

Rules for the body:

- `quantity`: a JSON number or a string, greater than 0, with at most 3 decimals and at most 999999999.999 (`numeric(12,3)`). A whole number for a `pcs` Product. `2.5`, `"2.5"` and `"2.500"` are the same quantity.
- `comment`: optional, trimmed, at most 500 characters. Empty or `null` is stored as `null`.

### Endpoints

| Request                                                  | Answer                                         |
| -------------------------------------------------------- | ---------------------------------------------- |
| `POST /products/:id/receipts` `{ quantity, comment? }`   | `201` the Receipt                              |
| `POST /products/:id/write-offs` `{ quantity, comment? }` | `201` the Write-off                            |
| `GET /products/:id/movements?limit&offset`               | `200` a page of the Product's Movement history |

```bash
curl -b cookies.txt -X POST http://localhost:3000/products/6f1c…/receipts \
  -H 'Content-Type: application/json' \
  -d '{"quantity":"2.5","comment":"Invoice 2026-114"}'
```

### Write-offs

The Stock level never goes negative. A Write-off goes through only if the Stock level covers its quantity, and writing off exactly the Stock level is allowed and leaves `"0.000"`. When two Workers write off the same Product at once, the database checks them one after the other, so the second sees what the first left. One conditional update does both the check and the decrease ([ADR 0004](docs/adr/0004-stock-level-stored-with-the-product.md)). A refused Write-off changes nothing and adds nothing to the history.

```bash
curl -b cookies.txt -X POST http://localhost:3000/products/6f1c…/write-offs \
  -H 'Content-Type: application/json' \
  -d '{"quantity":3,"comment":"Damaged in transit"}'
```

### Movement history

`GET /products/:id/movements` answers an array of the Product's Movements of every kind, newest first (ties broken by id), so it reads like a bank statement: each one shows who recorded it and the Stock level it left behind. A Product without Movements answers `[]`.

- `limit`: how many Movements to answer, 1 to 200. Default 50.
- `offset`: how many of the newest to skip, from 0. Default 0.

```bash
curl -b cookies.txt 'http://localhost:3000/products/6f1c…/movements?limit=20&offset=20'
```

### Errors

- `400` with a `message` array naming the bad field, e.g. `["quantity: Quantity must be a whole number for a pcs Product"]`. Unknown fields, `recordedAt` among them, are refused too, and so is a Receipt that would take the Stock level past 999999999.999.
- `400` for a `limit` or `offset` that is not a whole number in its range, e.g. `["limit: Limit must be at most 200"]`, and for an unknown query parameter, e.g. `["query: Unrecognized key: \"limt\""]`.
- `404 {"statusCode":404,"message":"Product not found","error":"Not Found"}` for an unknown or malformed Product id.
- `409 {"statusCode":409,"code":"insufficient_stock","message":"Not enough stock: the Stock level is 2.000","stockLevel":"2.000"}` for a Write-off of more than the Stock level. `stockLevel` is the current Stock level, so the client can say how much is there.
- `401` without a valid Session, `415` for a body that is not `application/json`.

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
  products/            the Product catalogue and its Movements: /products endpoints,
                       field and quantity rules, errors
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

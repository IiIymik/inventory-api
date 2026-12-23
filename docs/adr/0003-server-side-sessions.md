# 0003. Server-side sessions for Worker authentication

- Status: accepted
- Date: 2026-12-23

## Context

Workers must sign in before they can use the API. A Session has to end exactly when we say: after 15 minutes without a request (Idle timeout), after 8 hours from login (Absolute lifetime), or at logout. A stateless token such as a JWT cannot be revoked before it expires and cannot slide an idle timeout without reissuing itself on every request.

## Decision

- **Sessions live in PostgreSQL.** `POST /auth/login` creates a row in `sessions` and sets a cookie with its ID. Every protected request looks the Session up. `POST /auth/logout` deletes the row, so the ID stops working at once.
- **Only a hash of the Session ID is stored.** The cookie carries 32 random bytes (base64url); the table keeps their SHA-256. A database dump does not hand out live Sessions.
- **Both limits are enforced in one statement**, against the database clock: a single `UPDATE ... RETURNING` checks the Idle timeout and the Absolute lifetime and refreshes `last_seen_at`. The limits are constants in code, not configuration.
- **The cookie is `__Host-session`**, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, with `Max-Age` equal to the Absolute lifetime. It is `Secure` in every environment; browsers and curl treat `http://localhost` as secure.
- **Protected by default.** A global guard requires a valid Session on every route; only routes marked `@Public()` skip it. Today those are `GET /health` and `POST /auth/login`. There is no registration endpoint: Workers are created from the server console with `pnpm worker:create`.
- **No CSRF token.** `SameSite=Lax` keeps the cookie off cross-site POST, PUT, PATCH and DELETE requests. On top of that, GET never changes state, and state-changing endpoints accept only `application/json`, which a cross-site form cannot send without a CORS preflight.
- **Passwords are hashed with argon2id.**

## Considered options

- **JWT in a cookie or header.** Rejected: no immediate revocation at logout, and the Idle timeout would need a refresh-token scheme.
- **Redis as the session store.** Rejected: another service to run for a small shop; PostgreSQL is already there.

## Consequences

- Every protected request costs one write to `sessions`. That is negligible at this scale.
- Expired rows are deleted when a request finds them and in bulk at each login. There is no background job.
- Any new state-changing endpoint must be a non-GET method that accepts JSON. Breaking that rule reopens CSRF.

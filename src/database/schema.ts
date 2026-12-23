// Drizzle table definitions live here. drizzle-kit reads this file to generate
// SQL migrations into ./drizzle (see docs/adr/0002-sql-migrations-via-drizzle-kit.md).
import { index, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/** Workers sign in to the API. `username` is stored lowercase. */
export const workers = pgTable('workers', {
  id: uuid('id').primaryKey().defaultRandom(),
  username: text('username').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * One row per Session. The key is the SHA-256 of the Session ID; the ID
 * itself is only ever in the Worker's cookie (docs/adr/0003-server-side-sessions.md).
 */
export const sessions = pgTable(
  'sessions',
  {
    idHash: text('id_hash').primaryKey(),
    workerId: uuid('worker_id')
      .notNull()
      .references(() => workers.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index('sessions_worker_id_idx').on(table.workerId),
    // Make the bulk purge of expired Sessions cheap.
    index('sessions_created_at_idx').on(table.createdAt),
    index('sessions_last_seen_at_idx').on(table.lastSeenAt),
  ],
);

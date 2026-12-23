// Drizzle table definitions live here. drizzle-kit reads this file to generate
// SQL migrations into ./drizzle (see docs/adr/0002-sql-migrations-via-drizzle-kit.md).
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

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

/** The unique index on `lower(sku)`, named where a clash on it is caught. */
export const PRODUCTS_SKU_UNIQUE_INDEX = 'products_sku_lower_idx';

/** The Units a Product can be counted in (GLOSSARY.md). A new one needs a migration. */
export const unitEnum = pgEnum('unit', ['pcs', 'kg', 'l', 'm']);

/**
 * The Product catalogue. Each row carries its Stock level, which only the
 * code that records Movements may change (docs/adr/0004-stock-level-stored-with-the-product.md).
 * The SKU is stored as typed and unique in any letter case.
 */
export const products = pgTable(
  'products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    sku: text('sku').notNull(),
    unit: unitEnum('unit').notNull(),
    stockLevel: numeric('stock_level', { precision: 12, scale: 3 })
      .notNull()
      .default('0'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex(PRODUCTS_SKU_UNIQUE_INDEX).on(sql`lower(${table.sku})`),
    check('products_stock_level_non_negative', sql`${table.stockLevel} >= 0`),
  ],
);

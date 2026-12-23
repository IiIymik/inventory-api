import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, gte, type SQL, sql } from 'drizzle-orm';
import type { Database } from '../database/database.js';
import { isNumericOverflow } from '../database/pg-errors.js';
import { movements, products, workers } from '../database/schema.js';
import type { Worker } from '../workers/workers.service.js';
import {
  type HistoryPage,
  isWholeQuantity,
  MAX_QUANTITY,
  type MovementRequest,
} from './movement-schemas.js';
import {
  InsufficientStockError,
  InvalidMovementError,
  ProductNotFoundError,
} from './product-errors.js';

/** A Movement as the API answers it. */
export interface Movement {
  id: string;
  kind: 'receipt' | 'write-off';
  quantity: string;
  stockLevelAfter: string;
  comment: string | null;
  recordedAt: Date;
  recordedBy: Worker;
}

/** The kinds of Movement, as the API spells them. */
export type MovementKind = Movement['kind'];

/** The kinds of Movement, as the database spells them. */
type StoredKind = (typeof movements.$inferSelect)['kind'];

/** What a kind of Movement does to the Product row it is recorded for. */
interface KindRules {
  stored: StoredKind;
  /** The Stock level once a Movement of this quantity is recorded. */
  stockLevelAfter(quantity: string): SQL;
  /** The condition the Stock level must meet first, if any (ADR 0004). */
  guard(quantity: string): SQL | undefined;
}

/** Everything that differs between the kinds of Movement, in one place. */
const KINDS: Record<MovementKind, KindRules> = {
  receipt: {
    stored: 'receipt',
    stockLevelAfter: (quantity) =>
      sql`${products.stockLevel} + ${quantity}::numeric`,
    guard: () => undefined,
  },
  'write-off': {
    stored: 'write_off',
    stockLevelAfter: (quantity) =>
      sql`${products.stockLevel} - ${quantity}::numeric`,
    guard: (quantity) => gte(products.stockLevel, sql`${quantity}::numeric`),
  },
};

/** The API's spelling of each stored kind: the reverse of KINDS' `stored`. */
const API_KIND: Record<StoredKind, MovementKind> = {
  receipt: 'receipt',
  write_off: 'write-off',
};

/**
 * Records Movements and answers a Product's Movement history. Its `record`
 * is the only code that changes a Product's Stock level
 * (docs/adr/0004-stock-level-stored-with-the-product.md); `history` only reads.
 */
@Injectable()
export class MovementsService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /**
   * Records a Movement of the given kind for the Product, by the Worker, and
   * answers it. The Stock level update and the Movement insert run in one
   * transaction; the Movement's Stock level after is what the update returned.
   * Throws ProductNotFoundError for an unknown Product and
   * InvalidMovementError for a fractional quantity of a `pcs` Product or a
   * Stock level that would no longer fit `numeric(12,3)`, and
   * InsufficientStockError for a Write-off of more than the Stock level.
   */
  async record(
    productId: string,
    kind: MovementKind,
    { quantity, comment }: MovementRequest,
    worker: Worker,
  ): Promise<Movement> {
    try {
      return await this.db.transaction(async (tx) => {
        const rules = KINDS[kind];
        // The update is the guard: a Write-off matches only while the Stock
        // level covers it (ADR 0004).
        const [product] = await tx
          .update(products)
          .set({ stockLevel: rules.stockLevelAfter(quantity) })
          .where(and(eq(products.id, productId), rules.guard(quantity)))
          .returning({ unit: products.unit, stockLevel: products.stockLevel });
        if (!product) {
          const [current] = await tx
            .select({ unit: products.unit, stockLevel: products.stockLevel })
            .from(products)
            .where(eq(products.id, productId));
          if (!current) throw new ProductNotFoundError();
          // A quantity the Unit refuses is a 400 whatever the Stock level.
          assertFitsUnit(quantity, current.unit);
          throw new InsufficientStockError(current.stockLevel);
        }
        // Checked after the update, which locks the row, so the Unit cannot
        // change in between; throwing rolls the update back.
        assertFitsUnit(quantity, product.unit);
        const [movement] = await tx
          .insert(movements)
          .values({
            productId,
            kind: rules.stored,
            quantity,
            stockLevelAfter: product.stockLevel,
            comment,
            recordedBy: worker.id,
          })
          .returning();
        return toMovement(movement, worker);
      });
    } catch (error) {
      if (isNumericOverflow(error)) {
        throw new InvalidMovementError(
          'quantity',
          `Quantity would take the Stock level past ${MAX_QUANTITY}`,
        );
      }
      throw error;
    }
  }

  /**
   * One page of the Product's Movements, newest first, ties broken by id.
   * Throws ProductNotFoundError for an unknown Product.
   */
  async history(
    productId: string,
    { limit, offset }: HistoryPage,
  ): Promise<Movement[]> {
    const rows = await this.db
      .select({
        movement: movements,
        worker: { id: workers.id, username: workers.username },
      })
      .from(movements)
      .innerJoin(workers, eq(workers.id, movements.recordedBy))
      .where(eq(movements.productId, productId))
      // NULLS LAST, as in movements_product_recorded_at_idx: a bare DESC
      // means NULLS FIRST, and Postgres would then sort instead of reading
      // the index in order, though neither column can be null.
      .orderBy(
        sql`${movements.recordedAt} desc nulls last`,
        sql`${movements.id} desc nulls last`,
      )
      .limit(limit)
      .offset(offset);
    // A Product with Movements cannot be deleted, so only an empty page can
    // mean an unknown Product.
    if (rows.length === 0 && !(await this.productExists(productId))) {
      throw new ProductNotFoundError();
    }
    return rows.map(({ movement, worker }) => toMovement(movement, worker));
  }

  private async productExists(productId: string): Promise<boolean> {
    const [product] = await this.db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.id, productId));
    return product !== undefined;
  }
}

/**
 * Throws InvalidMovementError for a fractional quantity of a `pcs` Product.
 */
function assertFitsUnit(
  quantity: string,
  unit: (typeof products.$inferSelect)['unit'],
): void {
  if (unit === 'pcs' && !isWholeQuantity(quantity)) {
    throw new InvalidMovementError(
      'quantity',
      'Quantity must be a whole number for a pcs Product',
    );
  }
}

/** A movements row, and the Worker who recorded it, as the API answers it. */
function toMovement(
  movement: typeof movements.$inferSelect,
  worker: Worker,
): Movement {
  return {
    id: movement.id,
    kind: API_KIND[movement.kind],
    quantity: movement.quantity,
    stockLevelAfter: movement.stockLevelAfter,
    comment: movement.comment,
    recordedAt: movement.recordedAt,
    recordedBy: { id: worker.id, username: worker.username },
  };
}

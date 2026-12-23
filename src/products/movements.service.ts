import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, gte, sql } from 'drizzle-orm';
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
        // A Write-off only matches while the Stock level covers it: the
        // conditional update is the guard (ADR 0004).
        const [product] = await tx
          .update(products)
          .set({
            stockLevel:
              kind === 'receipt'
                ? sql`${products.stockLevel} + ${quantity}::numeric`
                : sql`${products.stockLevel} - ${quantity}::numeric`,
          })
          .where(
            kind === 'receipt'
              ? eq(products.id, productId)
              : and(
                  eq(products.id, productId),
                  gte(products.stockLevel, sql`${quantity}::numeric`),
                ),
          )
          .returning({ unit: products.unit, stockLevel: products.stockLevel });
        if (!product) {
          const [current] = await tx
            .select({ stockLevel: products.stockLevel })
            .from(products)
            .where(eq(products.id, productId));
          if (!current) throw new ProductNotFoundError();
          throw new InsufficientStockError(current.stockLevel);
        }
        // Checked after the update, which locks the row, so the Unit cannot
        // change in between; throwing rolls the update back.
        if (product.unit === 'pcs' && !isWholeQuantity(quantity)) {
          throw new InvalidMovementError(
            'quantity',
            'Quantity must be a whole number for a pcs Product',
          );
        }
        const [movement] = await tx
          .insert(movements)
          .values({
            productId,
            kind: kind === 'write-off' ? 'write_off' : 'receipt',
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

/** A movements row, and the Worker who recorded it, as the API answers it. */
function toMovement(
  movement: typeof movements.$inferSelect,
  worker: Worker,
): Movement {
  return {
    id: movement.id,
    kind: movement.kind === 'write_off' ? 'write-off' : 'receipt',
    quantity: movement.quantity,
    stockLevelAfter: movement.stockLevelAfter,
    comment: movement.comment,
    recordedAt: movement.recordedAt,
    recordedBy: { id: worker.id, username: worker.username },
  };
}

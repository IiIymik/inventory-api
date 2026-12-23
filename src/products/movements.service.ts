import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq, sql } from 'drizzle-orm';
import type { Database } from '../database/database.js';
import { isNumericOverflow } from '../database/pg-errors.js';
import { movements, products } from '../database/schema.js';
import type { Worker } from '../workers/workers.service.js';
import {
  isWholeQuantity,
  MAX_QUANTITY,
  type MovementRequest,
} from './movement-schemas.js';
import {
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

/** The kinds of Movement this service records so far. */
export type RecordableKind = 'receipt';

/**
 * Records Movements. Its `record` is the only code that changes a Product's
 * Stock level (docs/adr/0004-stock-level-stored-with-the-product.md).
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
   * Stock level that would no longer fit `numeric(12,3)`.
   */
  async record(
    productId: string,
    kind: RecordableKind,
    { quantity, comment }: MovementRequest,
    worker: Worker,
  ): Promise<Movement> {
    try {
      return await this.db.transaction(async (tx) => {
        const [product] = await tx
          .update(products)
          .set({
            stockLevel: sql`${products.stockLevel} + ${quantity}::numeric`,
          })
          .where(eq(products.id, productId))
          .returning({ unit: products.unit, stockLevel: products.stockLevel });
        if (!product) throw new ProductNotFoundError();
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
            kind,
            quantity,
            stockLevelAfter: product.stockLevel,
            comment,
            recordedBy: worker.id,
          })
          .returning();
        return {
          id: movement.id,
          kind: movement.kind === 'write_off' ? 'write-off' : 'receipt',
          quantity: movement.quantity,
          stockLevelAfter: movement.stockLevelAfter,
          comment: movement.comment,
          recordedAt: movement.recordedAt,
          recordedBy: { id: worker.id, username: worker.username },
        };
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
}

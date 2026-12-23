import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq, sql } from 'drizzle-orm';
import type { Database } from '../database/database.js';
import {
  MOVEMENTS_PRODUCT_FOREIGN_KEY,
  movements,
  PRODUCTS_SKU_UNIQUE_INDEX,
  products,
} from '../database/schema.js';
import {
  isForeignKeyViolation,
  isUniqueViolation,
} from '../database/pg-errors.js';
import {
  ProductHasMovementsError,
  ProductNotFoundError,
  SkuTakenError,
} from './product-errors.js';
import type { NewProduct, ProductChanges } from './product-schemas.js';

/** A Product as stored and answered, with its Stock level. */
export type Product = typeof products.$inferSelect;

/**
 * Runs a write and rethrows its error as the domain error `translate` makes
 * of it; an error `translate` does not know passes through.
 */
async function translatingErrors<T>(
  write: () => Promise<T>,
  translate: (error: unknown) => Error | undefined,
): Promise<T> {
  try {
    return await write();
  } catch (error) {
    throw translate(error) ?? error;
  }
}

/**
 * Runs a write, turning a clash on the case-insensitive SKU index into
 * SkuTakenError. `sku` is the SKU the write sets; a write that sets none
 * cannot clash, so its errors pass through.
 */
function guardSku<T>(
  sku: string | undefined,
  write: () => Promise<T>,
): Promise<T> {
  return translatingErrors(write, (error) =>
    sku !== undefined && isUniqueViolation(error, PRODUCTS_SKU_UNIQUE_INDEX)
      ? new SkuTakenError(sku)
      : undefined,
  );
}

/** True when the changes give the Product a SKU or Unit other than its own. */
function changesSkuOrUnit(current: Product, changes: ProductChanges): boolean {
  return (
    (changes.sku !== undefined && changes.sku !== current.sku) ||
    (changes.unit !== undefined && changes.unit !== current.unit)
  );
}

/** True once the Product has its first Movement. */
async function hasMovements(
  db: Pick<Database, 'select'>,
  productId: string,
): Promise<boolean> {
  const [movement] = await db
    .select({ id: movements.id })
    .from(movements)
    .where(eq(movements.productId, productId))
    .limit(1);
  return movement !== undefined;
}

/**
 * The Product catalogue. It never writes the Stock level: only recording a
 * Movement may (docs/adr/0004-stock-level-stored-with-the-product.md).
 */
@Injectable()
export class ProductsService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Throws SkuTakenError when the SKU is taken in any letter case. */
  async create(product: NewProduct): Promise<Product> {
    const [created] = await guardSku(product.sku, () =>
      this.db.insert(products).values(product).returning(),
    );
    return created;
  }

  /**
   * Every Product, sorted by SKU ignoring letter case. The byte-order
   * collation keeps the order the same whatever the database's locale.
   */
  list(): Promise<Product[]> {
    return this.db
      .select()
      .from(products)
      .orderBy(sql`lower(${products.sku}) collate "C"`);
  }

  /** Throws ProductNotFoundError when no Product has the id. */
  async get(id: string): Promise<Product> {
    const [product] = await this.db
      .select()
      .from(products)
      .where(eq(products.id, id));
    if (!product) throw new ProductNotFoundError();
    return product;
  }

  /**
   * Changes the fields given and answers the Product. Throws
   * ProductNotFoundError for an unknown id, SkuTakenError when the new SKU is
   * another Product's in any letter case, and ProductHasMovementsError when
   * the SKU or Unit would change on a Product with a Movement; a refused edit
   * changes nothing. A SKU or Unit equal to the current one is no change.
   */
  async edit(id: string, changes: ProductChanges): Promise<Product> {
    if (Object.keys(changes).length === 0) return this.get(id);
    return guardSku(changes.sku, () =>
      this.db.transaction(async (tx) => {
        // Recording a Movement updates this row first (ADR 0004), so the
        // lock makes a first Movement and this edit take turns.
        const [current] = await tx
          .select()
          .from(products)
          .where(eq(products.id, id))
          .for('update');
        if (!current) throw new ProductNotFoundError();
        if (
          changesSkuOrUnit(current, changes) &&
          (await hasMovements(tx, id))
        ) {
          throw new ProductHasMovementsError();
        }
        const [edited] = await tx
          .update(products)
          .set(changes)
          .where(eq(products.id, id))
          .returning();
        return edited;
      }),
    );
  }

  /**
   * Throws ProductNotFoundError when no Product has the id and
   * ProductHasMovementsError when it has a Movement, which the database's
   * restrict reference refuses to orphan.
   */
  async delete(id: string): Promise<void> {
    const deleted = await translatingErrors(
      () =>
        this.db
          .delete(products)
          .where(eq(products.id, id))
          .returning({ id: products.id }),
      (error) =>
        isForeignKeyViolation(error, MOVEMENTS_PRODUCT_FOREIGN_KEY)
          ? new ProductHasMovementsError()
          : undefined,
    );
    if (deleted.length === 0) throw new ProductNotFoundError();
  }
}

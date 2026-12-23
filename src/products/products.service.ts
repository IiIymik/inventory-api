import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq, sql } from 'drizzle-orm';
import type { Database } from '../database/database.js';
import { PRODUCTS_SKU_UNIQUE_INDEX, products } from '../database/schema.js';
import { isUniqueViolation } from '../database/unique-violation.js';
import { ProductNotFoundError, SkuTakenError } from './product-errors.js';
import type { NewProduct, ProductChanges } from './product-schemas.js';

/** A Product as stored and answered, with its Stock level. */
export type Product = typeof products.$inferSelect;

/**
 * Runs a write, turning a clash on the case-insensitive SKU index into
 * SkuTakenError. `sku` is the SKU the write sets; a write that sets none
 * cannot clash, so its errors pass through.
 */
async function guardSku<T>(
  sku: string | undefined,
  write: () => Promise<T>,
): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (
      sku !== undefined &&
      isUniqueViolation(error, PRODUCTS_SKU_UNIQUE_INDEX)
    ) {
      throw new SkuTakenError(sku);
    }
    throw error;
  }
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
   * ProductNotFoundError for an unknown id and SkuTakenError when the new
   * SKU is another Product's in any letter case.
   */
  async edit(id: string, changes: ProductChanges): Promise<Product> {
    if (Object.keys(changes).length === 0) return this.get(id);
    const [edited] = await guardSku(changes.sku, () =>
      this.db
        .update(products)
        .set(changes)
        .where(eq(products.id, id))
        .returning(),
    );
    if (!edited) throw new ProductNotFoundError();
    return edited;
  }

  /** Throws ProductNotFoundError when no Product has the id. */
  async delete(id: string): Promise<void> {
    const deleted = await this.db
      .delete(products)
      .where(eq(products.id, id))
      .returning({ id: products.id });
    if (deleted.length === 0) throw new ProductNotFoundError();
  }
}

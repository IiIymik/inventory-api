import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq, sql } from 'drizzle-orm';
import type { Database } from '../database/database.js';
import { products } from '../database/schema.js';
import { isUniqueViolation } from '../database/unique-violation.js';
import { ProductNotFoundError, SkuTakenError } from './product-errors.js';

export type Unit = (typeof products.unit.enumValues)[number];

export interface Product {
  id: string;
  name: string;
  sku: string;
  unit: Unit;
  /** The Stock level as a decimal string with three decimals. */
  stockLevel: string;
  createdAt: Date;
}

export interface NewProduct {
  name: string;
  sku: string;
  unit: Unit;
}

/** Runs a write, turning a clash on the case-insensitive SKU index into SkuTakenError. */
async function guardSku<T>(sku: string, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isUniqueViolation(error, 'products_sku_lower_idx')) {
      throw new SkuTakenError(sku);
    }
    throw error;
  }
}

export type ProductChanges = Partial<NewProduct>;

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
    // Only a new SKU can clash, so the fallback is never reported.
    const [edited] = await guardSku(changes.sku ?? '', () =>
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

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseFilters,
} from '@nestjs/common';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { ProductErrorsFilter } from './product-errors.filter.js';
import { ProductIdPipe } from './product-id.pipe.js';
import {
  createProductSchema,
  editProductSchema,
  type NewProduct,
  type ProductChanges,
} from './product-schemas.js';
import { type Product, ProductsService } from './products.service.js';

/**
 * The Product catalogue. Every route needs a Session. A Product answers as
 * `{ id, name, sku, unit, stockLevel, createdAt }`; an unknown or malformed
 * id is a `404`, and a bad body a `400` naming the field.
 */
@Controller('products')
@UseFilters(ProductErrorsFilter)
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  /** `201` the new Product, Stock level `"0.000"`; `409 sku_taken`. */
  @Post()
  create(
    @Body(new ZodValidationPipe(createProductSchema)) body: NewProduct,
  ): Promise<Product> {
    return this.products.create(body);
  }

  /** `200` every Product, sorted by SKU ignoring letter case. */
  @Get()
  list(): Promise<Product[]> {
    return this.products.list();
  }

  /** `200` the Product. */
  @Get(':id')
  get(@Param('id', ProductIdPipe) id: string): Promise<Product> {
    return this.products.get(id);
  }

  /**
   * `200` the Product with the fields given changed; `409 sku_taken`, and
   * `409 product_has_movements` for a new SKU or Unit once it has a Movement.
   */
  @Patch(':id')
  edit(
    @Param('id', ProductIdPipe) id: string,
    @Body(new ZodValidationPipe(editProductSchema)) body: ProductChanges,
  ): Promise<Product> {
    return this.products.edit(id, body);
  }

  /** `204`: the Product is deleted; `409 product_has_movements` once it has a Movement. */
  @Delete(':id')
  @HttpCode(204)
  delete(@Param('id', ProductIdPipe) id: string): Promise<void> {
    return this.products.delete(id);
  }
}

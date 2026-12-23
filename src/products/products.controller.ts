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
  type CreateProductBody,
  createProductSchema,
  type EditProductBody,
  editProductSchema,
} from './product-schemas.js';
import { type Product, ProductsService } from './products.service.js';

@Controller('products')
@UseFilters(ProductErrorsFilter)
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Post()
  create(
    @Body(new ZodValidationPipe(createProductSchema)) body: CreateProductBody,
  ): Promise<Product> {
    return this.products.create(body);
  }

  @Get()
  list(): Promise<Product[]> {
    return this.products.list();
  }

  @Get(':id')
  get(@Param('id', ProductIdPipe) id: string): Promise<Product> {
    return this.products.get(id);
  }

  @Patch(':id')
  edit(
    @Param('id', ProductIdPipe) id: string,
    @Body(new ZodValidationPipe(editProductSchema)) body: EditProductBody,
  ): Promise<Product> {
    return this.products.edit(id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  delete(@Param('id', ProductIdPipe) id: string): Promise<void> {
    return this.products.delete(id);
  }
}

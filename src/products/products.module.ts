import { Module } from '@nestjs/common';
import { MovementsController } from './movements.controller.js';
import { MovementsService } from './movements.service.js';
import { ProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';

@Module({
  controllers: [ProductsController, MovementsController],
  providers: [ProductsService, MovementsService],
})
export class ProductsModule {}

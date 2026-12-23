import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  UseFilters,
} from '@nestjs/common';
import { CurrentWorker } from '../auth/current-worker.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import type { Worker } from '../workers/workers.service.js';
import {
  type HistoryPage,
  historyQuerySchema,
  type MovementRequest,
  recordMovementSchema,
} from './movement-schemas.js';
import { type Movement, MovementsService } from './movements.service.js';
import { ProductErrorsFilter } from './product-errors.filter.js';
import { ProductIdPipe } from './product-id.pipe.js';

/**
 * Movements of one Product. Every route needs a Session. A Movement answers
 * as `{ id, kind, quantity, stockLevelAfter, comment, recordedAt,
 * recordedBy: { id, username } }`. Movements are append-only: there is no
 * route to edit or delete one.
 */
@Controller('products/:id')
@UseFilters(ProductErrorsFilter)
export class MovementsController {
  constructor(private readonly movements: MovementsService) {}

  /** `201` the Receipt, by the signed-in Worker; `404` for an unknown Product. */
  @Post('receipts')
  recordReceipt(
    @Param('id', ProductIdPipe) productId: string,
    @Body(new ZodValidationPipe(recordMovementSchema)) body: MovementRequest,
    @CurrentWorker() worker: Worker,
  ): Promise<Movement> {
    return this.movements.record(productId, 'receipt', body, worker);
  }

  /** `201` the Write-off, by the signed-in Worker; `404` for an unknown Product. */
  @Post('write-offs')
  recordWriteOff(
    @Param('id', ProductIdPipe) productId: string,
    @Body(new ZodValidationPipe(recordMovementSchema)) body: MovementRequest,
    @CurrentWorker() worker: Worker,
  ): Promise<Movement> {
    return this.movements.record(productId, 'write-off', body, worker);
  }

  /**
   * `200` a page of the Product's Movements, newest first: `?limit` 1–200
   * (default 50), `?offset` from 0 (default 0); `400` for another value or
   * an unknown parameter.
   */
  @Get('movements')
  history(
    @Param('id', ProductIdPipe) productId: string,
    @Query(new ZodValidationPipe(historyQuerySchema, 'query'))
    page: HistoryPage,
  ): Promise<Movement[]> {
    return this.movements.history(productId, page);
  }
}

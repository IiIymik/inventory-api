import {
  type ArgumentsHost,
  BadRequestException,
  Catch,
  ConflictException,
  type ExceptionFilter,
  type HttpException,
  NotFoundException,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  InsufficientStockError,
  InvalidMovementError,
  ProductHasMovementsError,
  ProductNotFoundError,
  SkuTakenError,
} from './product-errors.js';

type ProductError =
  | ProductNotFoundError
  | SkuTakenError
  | InvalidMovementError
  | InsufficientStockError
  | ProductHasMovementsError;

/**
 * Answers the Products and Movements services' errors: `404` for an unknown
 * Product, `400` naming the field for a Movement that breaks a rule, and
 * `409 { statusCode, code, message }` for a conflict, with a `code` a client
 * can act on: `sku_taken`, `product_has_movements`, or `insufficient_stock`,
 * which adds the current `stockLevel`.
 */
@Catch(
  ProductNotFoundError,
  SkuTakenError,
  InvalidMovementError,
  InsufficientStockError,
  ProductHasMovementsError,
)
export class ProductErrorsFilter implements ExceptionFilter {
  catch(error: ProductError, host: ArgumentsHost): void {
    const exception = toHttpException(error);
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(exception.getStatus())
      .json(exception.getResponse());
  }
}

function toHttpException(error: ProductError): HttpException {
  if (error instanceof ProductNotFoundError) {
    return new NotFoundException(error.message);
  }
  if (error instanceof InvalidMovementError) {
    return new BadRequestException([`${error.field}: ${error.message}`]);
  }
  if (error instanceof InsufficientStockError) {
    return conflict('insufficient_stock', error, {
      stockLevel: error.stockLevel,
    });
  }
  if (error instanceof ProductHasMovementsError) {
    return conflict('product_has_movements', error);
  }
  return conflict('sku_taken', error);
}

/** A `409 { statusCode, code, message }`, plus any fields the code adds. */
function conflict(
  code: string,
  error: Error,
  extra: object = {},
): ConflictException {
  return new ConflictException({
    statusCode: 409,
    code,
    message: error.message,
    ...extra,
  });
}

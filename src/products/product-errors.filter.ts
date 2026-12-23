import {
  type ArgumentsHost,
  Catch,
  ConflictException,
  type ExceptionFilter,
  type HttpException,
  NotFoundException,
} from '@nestjs/common';
import type { Response } from 'express';
import { ProductNotFoundError, SkuTakenError } from './product-errors.js';

type ProductError = ProductNotFoundError | SkuTakenError;

/**
 * Answers the Products service's errors: `404` for an unknown Product and
 * `409 { statusCode, code, message }` for a conflict, with a `code` a client
 * can act on.
 */
@Catch(ProductNotFoundError, SkuTakenError)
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
  return new ConflictException({
    statusCode: 409,
    code: 'sku_taken',
    message: error.message,
  });
}

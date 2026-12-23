import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { Worker } from '../workers/workers.service.js';

declare module 'express' {
  interface Request {
    /** The signed-in Worker, set by SessionGuard on protected routes. */
    worker?: Worker;
  }
}

/** The signed-in Worker. Only on routes that are not `@Public()`. */
export const CurrentWorker = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Worker => {
    const worker = context.switchToHttp().getRequest<Request>().worker;
    if (!worker) {
      throw new Error('@CurrentWorker() used on a route without a Session');
    }
    return worker;
  },
);

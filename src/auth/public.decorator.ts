import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** Marks a handler or controller as reachable without a Session. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

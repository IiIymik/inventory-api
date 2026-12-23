import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import type { Database } from '../database/database.js';
import { sessions } from '../database/schema.js';

/** The database key of a Session: the SHA-256 of its ID, never the ID itself. */
function hashSessionId(sessionId: string): string {
  return createHash('sha256').update(sessionId).digest('hex');
}

@Injectable()
export class SessionsService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Starts a Session for the Worker and returns its ID, for the cookie only. */
  async create(workerId: string): Promise<string> {
    const sessionId = randomBytes(32).toString('base64url');
    await this.db
      .insert(sessions)
      .values({ idHash: hashSessionId(sessionId), workerId });
    return sessionId;
  }
}

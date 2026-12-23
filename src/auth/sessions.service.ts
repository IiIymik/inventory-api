import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { eq } from 'drizzle-orm';
import type { Database } from '../database/database.js';
import { sessions, workers } from '../database/schema.js';
import type { Worker } from '../workers/workers.service.js';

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

  /**
   * Returns the Worker the Session ID belongs to, or undefined when no Session
   * has it. Expiry is not enforced yet (#6).
   */
  async findWorker(sessionId: string): Promise<Worker | undefined> {
    const [worker] = await this.db
      .select({ id: workers.id, username: workers.username })
      .from(sessions)
      .innerJoin(workers, eq(sessions.workerId, workers.id))
      .where(eq(sessions.idHash, hashSessionId(sessionId)));
    return worker;
  }

  /** Ends the Session with this ID; the Worker's other Sessions stay alive. */
  async delete(sessionId: string): Promise<void> {
    await this.db
      .delete(sessions)
      .where(eq(sessions.idHash, hashSessionId(sessionId)));
  }
}

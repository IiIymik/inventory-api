import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, gt, not, sql } from 'drizzle-orm';
import type { Database } from '../database/database.js';
import { sessions, workers } from '../database/schema.js';
import type { Worker } from '../workers/workers.service.js';
import { ABSOLUTE_LIFETIME_MS, IDLE_TIMEOUT_MS } from './session.constants.js';

/** The database key of a Session: the SHA-256 of its ID, never the ID itself. */
function hashSessionId(sessionId: string): string {
  return createHash('sha256').update(sessionId).digest('hex');
}

/** A Postgres interval of the given milliseconds. */
function interval(ms: number) {
  return sql`make_interval(secs => ${ms / 1000})`;
}

/**
 * True for a Session within both its Idle timeout and its Absolute lifetime,
 * by the database clock.
 */
const isLive = and(
  gt(sessions.lastSeenAt, sql`now() - ${interval(IDLE_TIMEOUT_MS)}`),
  gt(sessions.createdAt, sql`now() - ${interval(ABSOLUTE_LIFETIME_MS)}`),
)!;

@Injectable()
export class SessionsService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /**
   * Starts a Session for the Worker and returns its ID, for the cookie only.
   * Deletes every expired Session first, of any Worker: logins are when
   * expired rows are purged in bulk (ADR-0003).
   */
  async create(workerId: string): Promise<string> {
    await this.db.delete(sessions).where(not(isLive));
    const sessionId = randomBytes(32).toString('base64url');
    await this.db
      .insert(sessions)
      .values({ idHash: hashSessionId(sessionId), workerId });
    return sessionId;
  }

  /**
   * Returns the Worker of the live Session with this ID and refreshes its
   * Idle timeout: one statement, checking both limits against the database
   * clock. Returns undefined when no live Session has the ID, deleting the
   * Session if it has expired.
   */
  async findWorker(sessionId: string): Promise<Worker | undefined> {
    const idHash = hashSessionId(sessionId);
    const [worker] = await this.db
      .update(sessions)
      .set({ lastSeenAt: sql`now()` })
      .from(workers)
      .where(
        and(
          eq(sessions.idHash, idHash),
          eq(sessions.workerId, workers.id),
          isLive,
        ),
      )
      .returning({ id: workers.id, username: workers.username });
    if (!worker) {
      await this.db
        .delete(sessions)
        .where(and(eq(sessions.idHash, idHash), not(isLive)));
    }
    return worker;
  }

  /** Ends the Session with this ID; the Worker's other Sessions stay alive. */
  async delete(sessionId: string): Promise<void> {
    await this.db
      .delete(sessions)
      .where(eq(sessions.idHash, hashSessionId(sessionId)));
  }
}

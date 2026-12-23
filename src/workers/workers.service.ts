import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { hash, verify } from '@node-rs/argon2';
import { eq } from 'drizzle-orm';
import type { Database } from '../database/database.js';
import { workers } from '../database/schema.js';
import {
  normaliseUsername,
  parsePassword,
  parseUsername,
} from './worker-credentials.js';

export interface Worker {
  id: string;
  username: string;
}

export class UsernameTakenError extends Error {
  constructor(username: string) {
    super(`Username "${username}" is taken`);
  }
}

@Injectable()
export class WorkersService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /**
   * Creates a Worker. Throws InvalidWorkerCredentialsError for a bad username
   * or password and UsernameTakenError when the username exists in any case.
   */
  async create(username: string, password: string): Promise<Worker> {
    const normalised = parseUsername(username);
    // argon2id with the library's default parameters.
    const passwordHash = await hash(parsePassword(password));
    const [worker] = await this.db
      .insert(workers)
      .values({ username: normalised, passwordHash })
      .onConflictDoNothing({ target: workers.username })
      .returning({ id: workers.id, username: workers.username });
    if (!worker) throw new UsernameTakenError(normalised);
    return worker;
  }

  /** Returns the Worker when the username (any case) and password match. */
  async verifyCredentials(
    username: string,
    password: string,
  ): Promise<Worker | undefined> {
    const [row] = await this.db
      .select()
      .from(workers)
      .where(eq(workers.username, normaliseUsername(username)));
    if (!row || !(await verify(row.passwordHash, password))) return undefined;
    return { id: row.id, username: row.username };
  }
}

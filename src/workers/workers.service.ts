import { randomBytes } from 'node:crypto';
import { Injectable, type OnModuleInit } from '@nestjs/common';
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
export class WorkersService implements OnModuleInit {
  /**
   * A hash, made like a Worker's, of a password nobody knows. Verified against
   * when the username is unknown, so that answer takes as long as a wrong
   * password and does not reveal which usernames exist.
   */
  private dummyPasswordHash!: string;

  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Made at startup, so the first unknown username costs no extra hash. */
  async onModuleInit(): Promise<void> {
    this.dummyPasswordHash = await hash(randomBytes(32).toString('base64url'));
  }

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
    const passwordHash = row?.passwordHash ?? this.dummyPasswordHash;
    const matches = await verify(passwordHash, password);
    if (!row || !matches) return undefined;
    return { id: row.id, username: row.username };
  }
}

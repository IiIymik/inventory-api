import { Injectable } from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { sql } from 'drizzle-orm';
import type { Database } from '../database/database.js';

@Injectable()
export class HealthService {
  constructor(@InjectDrizzle() private readonly db: Database) {}

  /** Returns true when the database answers a trivial query. */
  async isDatabaseUp(): Promise<boolean> {
    try {
      await this.db.execute(sql`select 1`);
      return true;
    } catch {
      return false;
    }
  }
}

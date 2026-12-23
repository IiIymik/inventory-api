import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module.js';
import { validateEnv } from './config/env.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthModule } from './health/health.module.js';
import { ProductsModule } from './products/products.module.js';
import { WorkersModule } from './workers/workers.module.js';

@Module({
  imports: [
    // Values already in process.env take precedence over .env.
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    DatabaseModule,
    HealthModule,
    WorkersModule,
    AuthModule,
    ProductsModule,
  ],
})
export class AppModule {}

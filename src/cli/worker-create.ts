// `pnpm worker:create <username>`: creates a Worker from the server console.
// Prompts twice for a hidden password in a terminal; reads it from stdin otherwise.
import 'reflect-metadata';
import { argv, stderr, stdin, stdout } from 'node:process';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import {
  InvalidWorkerCredentialsError,
  parseUsername,
} from '../workers/worker-credentials.js';
import {
  UsernameTakenError,
  WorkersService,
} from '../workers/workers.service.js';
import {
  PromptCancelledError,
  promptHidden,
  readPasswordFromStdin,
} from './password-input.js';

class UsageError extends Error {}

async function readPassword(): Promise<string> {
  if (!stdin.isTTY) return readPasswordFromStdin();
  const password = await promptHidden('Password: ');
  const confirmation = await promptHidden('Confirm password: ');
  if (password !== confirmation) throw new UsageError('Passwords do not match');
  return password;
}

async function main(): Promise<void> {
  const [username, ...rest] = argv.slice(2);
  if (!username || rest.length > 0) {
    throw new UsageError('Usage: pnpm worker:create <username>');
  }
  // Fail on a bad username before asking for a password.
  parseUsername(username);
  const password = await readPassword();

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const worker = await app.get(WorkersService).create(username, password);
    stdout.write(`Created Worker ${worker.username} (${worker.id})\n`);
  } finally {
    await app.close();
  }
}

try {
  await main();
} catch (error) {
  if (
    error instanceof UsageError ||
    error instanceof PromptCancelledError ||
    error instanceof InvalidWorkerCredentialsError ||
    error instanceof UsernameTakenError
  ) {
    stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  } else {
    throw error;
  }
}

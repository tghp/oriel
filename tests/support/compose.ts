import { execFileSync } from 'node:child_process';
import path from 'node:path';

const COMPOSE_FILE = path.resolve(__dirname, '../docker/docker-compose.yml');

/**
 * Run a docker compose subcommand against the E2E stack and return stdout.
 * Args are passed as an array — no shell quoting pitfalls. Throws on a
 * non-zero exit, which is what specs want: a stack that can't be driven is a
 * failed test, not a silently skipped assertion.
 */
export function compose(args: string[]): string {
  return execFileSync('docker', ['compose', '-f', COMPOSE_FILE, ...args], {
    encoding: 'utf8',
  }).trim();
}

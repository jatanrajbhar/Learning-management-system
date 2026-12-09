/**
 * Builds the API and the three Next.js apps for an end-to-end run. The apps go to .next-e2e (not
 * .next) because their API address is fixed at build time. Usage: node scripts/build.mjs
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { nextEnv } from '../env.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const run = (args, env = {}) =>
  execFileSync('pnpm', args, {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

run(['turbo', 'run', 'build', '--filter=@codeforge/api...']);
// --force: Turbo's cache does not know about the e2e API address.
run(
  [
    'turbo',
    'run',
    'build',
    '--force',
    '--concurrency=1',
    '--filter=@codeforge/site',
    '--filter=@codeforge/learn',
    '--filter=@codeforge/admin',
  ],
  nextEnv,
);

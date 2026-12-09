/**
 * Starts the end-to-end stack (API, SITE, LEARN, ADMIN on ports 4100 and 3100–3102) from the
 * builds made by scripts/build.mjs, for Lighthouse or for looking around. Ctrl+C stops it all.
 *
 *   node scripts/serve.mjs [site|learn|admin ...]   (default: all three apps)
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { apiEnv, nextEnv, PORTS, URLS } from '../env.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const apps = process.argv.slice(2).length ? process.argv.slice(2) : ['site', 'learn', 'admin'];
const children = [];

const start = (name, command, cwd, env) => {
  const child = spawn(command, {
    cwd,
    env: { ...process.env, ...env },
    shell: true,
    stdio: 'inherit',
  });
  child.on('exit', (code) => console.info(`${name} stopped (${code ?? 'signal'})`));
  children.push(child);
};

start('api', 'node dist/main.js', `${root}/services/api`, apiEnv);
for (const app of apps) {
  start(app, `pnpm --filter @codeforge/${app} exec next start --port ${PORTS[app]}`, root, {
    ...nextEnv,
    NODE_ENV: 'production',
  });
}
console.info(`API ${URLS.api} · ${apps.map((a) => `${a} ${URLS[a]}`).join(' · ')}`);

const stop = () => {
  for (const c of children) c.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

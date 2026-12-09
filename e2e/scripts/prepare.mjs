/**
 * Prepares a clean end-to-end environment: brings the codeforge_e2e database up to date and reloads the
 * demo seed, clears Redis database 7, and adds a short course so a whole run takes minutes.
 * Usage: node scripts/prepare.mjs (called by `pnpm --filter @codeforge/e2e test`).
 */
import { execSync } from 'node:child_process';
import { createConnection } from 'node:net';
import { fileURLToPath } from 'node:url';
import { createPrismaClient } from '@codeforge/db';
import { DATABASE_URL, E2E_COURSE, REDIS_URL } from '../env.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));

console.info('Resetting the codeforge_e2e database and loading the demo seed…');
// Apply migrations (creating codeforge_e2e if needed), then the demo seed, which empties every table
// first. Fixed commands, no user input.
for (const command of ['prisma migrate deploy', 'prisma db seed']) {
  execSync(`pnpm --filter @codeforge/db exec ${command}`, {
    cwd: root,
    env: { ...process.env, DATABASE_URL },
    stdio: 'inherit',
  });
}

// FLUSHDB on the e2e Redis database, spoken directly in the Redis protocol (no client needed).
await new Promise((resolve, reject) => {
  const url = new URL(REDIS_URL);
  const db = url.pathname.slice(1) || '0';
  const cmd = (...args) =>
    `*${args.length}\r\n${args.map((a) => `$${Buffer.byteLength(a)}\r\n${a}\r\n`).join('')}`;
  const socket = createConnection({ host: url.hostname, port: Number(url.port || 6379) }, () => {
    socket.write(cmd('SELECT', db) + cmd('FLUSHDB'));
  });
  let replies = '';
  socket.on('data', (d) => {
    replies += d.toString();
    if ((replies.match(/\r\n/g) ?? []).length >= 2) {
      socket.end();
      if (replies.includes('-ERR')) reject(new Error(`Redis: ${replies}`));
      else resolve();
    }
  });
  socket.on('error', reject);
});
console.info(`Cleared Redis database ${new URL(REDIS_URL).pathname.slice(1)}.`);

const prisma = createPrismaClient({ connectionString: DATABASE_URL });
const questions = Array.from({ length: 6 }, (_, q) => ({
  position: q + 1,
  prompt: `Async JavaScript question ${q + 1}: which statement is right?`,
  explanation: 'The transaction value under Section 14 is the starting point.',
  options: {
    create: [
      { position: 1, text: `Right answer ${q + 1}`, isCorrect: true },
      { position: 2, text: `Wrong answer ${q + 1}A`, isCorrect: false },
      { position: 3, text: `Wrong answer ${q + 1}B`, isCorrect: false },
      { position: 4, text: `Wrong answer ${q + 1}C`, isCorrect: false },
    ],
  },
}));
await prisma.course.create({
  data: {
    slug: E2E_COURSE.slug,
    title: E2E_COURSE.title,
    subtitle: 'A one-lecture course used by the end-to-end tests.',
    description: 'Promises, async/await and the event loop.',
    status: 'PUBLISHED',
    pricePaise: 99_900,
    validityDays: 365,
    position: 99,
    chapters: {
      create: {
        position: 1,
        title: 'Transaction value',
        status: 'PUBLISHED',
        subChapters: {
          create: {
            position: 1,
            title: 'Section 14 — the transaction value',
            status: 'PUBLISHED',
            video: {
              create: {
                provider: 'DEV_LOCAL',
                externalId: 'dev/videos/e2e-async-javascript.mp4',
                title: 'Section 14',
                durationSec: E2E_COURSE.lectureSeconds,
                status: 'READY',
              },
            },
            quiz: { create: { status: 'PUBLISHED', questions: { create: questions } } },
          },
        },
      },
    },
  },
});
await prisma.$disconnect();
console.info(`Created "${E2E_COURSE.title}" (${E2E_COURSE.lectureSeconds}-second lecture).`);

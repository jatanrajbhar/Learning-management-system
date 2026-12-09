#!/usr/bin/env node
/**
 * Copy guard (CLAUDE.md "Copy"): fails if user-facing text uses a banned word.
 * Scans the three apps, the shared UI, email templates and seeded content. Code comments are
 * ignored, so engineering notes such as "sequential unlocking" do not trip it.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// fileURLToPath decodes %20 and drive letters; a hand-rolled .pathname made every target miss
// silently when the checkout path contained a space.
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TARGETS = [
  'apps/site/app',
  'apps/site/components',
  'apps/learn/app',
  'apps/learn/components',
  'apps/admin/app',
  'apps/admin/components',
  'packages/ui/src',
  'services/api/src/email',
  'packages/db/prisma/seed-data.ts',
  'packages/db/prisma/legal-drafts.ts',
];
const BANNED = [
  /\bunlock(s|ed|ing)?\b/i,
  /\belevat(e|es|ed|ing)\b/i,
  /\bempower(s|ed|ing|ment)?\b/i,
  /\bseamless(ly)?\b/i,
  /\brevolutioni[sz](e|es|ed|ing)\b/i,
  /\bjourney(s)?\b/i,
  /\bdive in\b/i,
  /\bcutting[- ]edge\b/i,
  /\bsupercharg(e|es|ed|ing)\b/i,
  /\bgame[- ]changer(s)?\b/i,
  /\bnext[- ]level\b/i,
  /in today'?s fast[- ]paced world/i,
];

function files(path) {
  const full = join(ROOT, path);
  let stat;
  try {
    stat = statSync(full);
  } catch {
    return [];
  }
  if (stat.isFile()) return [full];
  return readdirSync(full, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) return [];
    const child = join(path, entry.name);
    if (entry.isDirectory()) return files(child);
    return /\.(tsx?|mdx?)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)
      ? [join(ROOT, child)]
      : [];
  });
}

const stripComments = (source) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

const scanned = TARGETS.flatMap(files);
if (scanned.length === 0) {
  console.error(`Copy check found no files to scan under ${ROOT}; the target paths are wrong.`);
  process.exit(1);
}

const problems = [];
for (const file of scanned) {
  const lines = stripComments(readFileSync(file, 'utf8')).split('\n');
  lines.forEach((line, i) => {
    for (const pattern of BANNED) {
      const match = pattern.exec(line);
      if (match) problems.push(`${relative(ROOT, file)}:${i + 1}  "${match[0]}"`);
    }
  });
}

if (problems.length) {
  console.error(
    `Banned copy words found (CLAUDE.md):\n${problems.map((p) => `  ${p}`).join('\n')}`,
  );
  process.exit(1);
}
console.info(`Copy check passed: no banned words in ${scanned.length} files.`);

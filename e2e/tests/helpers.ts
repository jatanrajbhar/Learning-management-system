import { expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MAILPIT_URL, URLS } from '../env.mjs';

/** Seed passwords, from packages/db/.env when present (as `pnpm db:seed` uses them). */
function seedEnv(): Record<string, string> {
  try {
    const text = readFileSync(
      fileURLToPath(new URL('../../packages/db/.env', import.meta.url)),
      'utf8',
    );
    return Object.fromEntries(
      text
        .split(/\r?\n/)
        .filter((l) => /^[A-Z_]+=/.test(l))
        .map((l) => [
          l.slice(0, l.indexOf('=')),
          l.slice(l.indexOf('=') + 1).replace(/^"|"$/g, ''),
        ]),
    );
  } catch {
    return {};
  }
}
const seed = seedEnv();
export const STUDENT_PASSWORD = seed.SEED_STUDENT_PASSWORD ?? 'Student-Local-Only-2026';
export const ADMIN_EMAIL = seed.SEED_ADMIN_EMAIL ?? 'admin@codeforge.local';
export const ADMIN_PASSWORD = seed.SEED_ADMIN_PASSWORD ?? 'Admin-Local-Only-2026';

/** Fails the test on any Content-Security-Policy violation or uncaught page error. */
export function watchForProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (msg) => {
    if (
      msg.type() === 'error' &&
      /Content Security Policy|Refused to (load|execute|connect)/i.test(msg.text())
    ) {
      problems.push(msg.text());
    }
  });
  page.on('pageerror', (err) => problems.push(`Page error: ${err.message}`));
  return problems;
}

/** The newest email to `to` in Mailpit, as plain text. */
export async function latestEmail(to: string, subject: RegExp): Promise<string> {
  for (let i = 0; i < 30; i++) {
    const res = await fetch(
      `${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`,
    );
    const { messages } = (await res.json()) as { messages: { ID: string; Subject: string }[] };
    const hit = messages.find((m) => subject.test(m.Subject));
    if (hit) {
      const full = (await (await fetch(`${MAILPIT_URL}/api/v1/message/${hit.ID}`)).json()) as {
        Text: string;
      };
      return full.Text;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No email "${subject}" to ${to} in Mailpit`);
}

export async function signInStudent(page: Page, email: string, password = STUDENT_PASSWORD) {
  await page.goto(`${URLS.learn}/login`);
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

export async function signInAdmin(page: Page) {
  await page.goto(`${URLS.admin}/login`);
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(ADMIN_EMAIL);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
}

/** Opens a Radix select by its label and picks an option. */
export async function choose(page: Page, label: string, option: string | RegExp) {
  await page.getByRole('combobox', { name: label }).click();
  await page.getByRole('option', { name: option }).first().click();
}

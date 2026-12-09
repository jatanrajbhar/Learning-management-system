import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { E2E_COURSE, URLS } from '../env.mjs';
import { signInAdmin, signInStudent, watchForProblems } from './helpers.js';

/**
 * WCAG 2.1 AA (CLAUDE.md): axe-core checks every rule it can automate on each page, at phone and
 * desktop widths. Automated checks find roughly a third of real problems; keyboard use, focus
 * order and screen-reader wording were also reviewed by hand (docs/ACCESSIBILITY.md).
 */
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function audit(page: Page, url: string) {
  const problems = watchForProblems(page);
  await page.goto(url);
  await page.waitForLoadState('networkidle');
  const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  const report = violations.map(
    (v) =>
      `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes
        .map((n) => n.target.join(' '))
        .slice(0, 5)
        .join('\n  ')}`,
  );
  // Soft: one run lists every page with a problem, rather than stopping at the first.
  expect.soft(report, `${url}\n${report.join('\n')}`).toEqual([]);
  expect.soft(problems, `${url}\n${problems.join('\n')}`).toEqual([]);
}

const SITE_PAGES = [
  '/',
  '/courses',
  `/courses/full-stack-web-development`,
  '/pricing',
  '/faculty',
  '/faq',
  '/contact',
  '/verify',
  '/legal/privacy',
];
const LEARN_PUBLIC = ['/login', '/register', '/forgot-password'];
const LEARN_SIGNED_IN = [
  '/dashboard',
  '/courses',
  `/courses/${E2E_COURSE.slug}`,
  '/certificates',
  '/leaderboard',
  '/referrals',
  '/account/orders',
  '/account/security',
  '/account/privacy',
  '/account/profile',
  '/progress',
  '/notes',
  '/doubts',
  '/announcements',
  '/help',
];
const ADMIN_SIGNED_IN = [
  '/',
  '/students',
  '/quiz-analytics',
  '/certificates',
  '/referrals',
  '/data-requests',
  '/payments',
  '/doubts',
  '/feedback',
];

for (const width of [375, 1280]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('public site', async ({ page }) => {
      for (const path of SITE_PAGES) await audit(page, `${URLS.site}${path}`);
    });

    test('student platform, signed out and signed in', async ({ page }) => {
      for (const path of LEARN_PUBLIC) await audit(page, `${URLS.learn}${path}`);
      await signInStudent(page, 'aditi.rao@example.com');
      for (const path of LEARN_SIGNED_IN) await audit(page, `${URLS.learn}${path}`);
    });

    test('admin panel', async ({ page }) => {
      await audit(page, `${URLS.admin}/login`);
      await signInAdmin(page);
      for (const path of ADMIN_SIGNED_IN) await audit(page, `${URLS.admin}${path}`);
    });
  });
}

import { expect, test } from '@playwright/test';
import { E2E_COURSE, URLS } from '../env.mjs';
import { choose, latestEmail, watchForProblems } from './helpers.js';

/**
 * The whole student journey (SPEC §2): register → confirm email → pay → watch → pass the test →
 * confirm the name → certificate → public verification. Every page runs under the production
 * Content-Security-Policy; any violation fails the test.
 */
test('register → pay → watch → quiz → certificate', async ({ page }) => {
  const problems = watchForProblems(page);
  const stamp = Date.now().toString().slice(-8);
  const email = `e2e.${stamp}@example.com`;
  const password = 'Event-Loop-2026!';

  await test.step('register', async () => {
    await page.goto(
      `${URLS.learn}/register?next=${encodeURIComponent(`/checkout?course=${E2E_COURSE.slug}`)}`,
    );
    await page.getByRole('textbox', { name: 'Full name' }).fill('Meenakshi Sundaram');
    await page.getByRole('textbox', { name: 'Email', exact: true }).fill(email);
    await page.getByRole('textbox', { name: 'Mobile number' }).fill(`97${stamp}`);
    await page.getByRole('textbox', { name: 'Password', exact: true }).fill(password);
    await choose(page, 'State or union territory', 'Tamil Nadu');
    await choose(page, 'Profession', 'Working developer');
    await page.getByRole('checkbox', { name: /I agree to the/ }).check();
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).toHaveURL(/\/checkout\?course=/);
  });

  await test.step('confirm the email address', async () => {
    const text = await latestEmail(email, /confirm|verify/i);
    const link = text.match(/https?:\/\/\S+\/verify-email\?token=[\w-]+/)?.[0];
    expect(link, 'verification link in the email').toBeTruthy();
    await page.goto(link!);
    await expect(page.getByRole('link', { name: 'Go to your dashboard' })).toBeVisible();
  });

  await test.step('pay', async () => {
    await page.goto(`${URLS.learn}/checkout?course=${E2E_COURSE.slug}`);
    await expect(page.getByText(E2E_COURSE.title).first()).toBeVisible();
    await page.getByRole('checkbox', { name: /Terms of Use/ }).check();
    await page.getByRole('button', { name: /^Pay ₹/ }).click();
    // Local runs use the fake gateway, which sends the same signed webhook Razorpay would.
    await page.getByRole('button', { name: 'Simulate successful payment' }).click();
    await expect(
      page.getByText(/payment (is )?(received|confirmed)|you now have access/i).first(),
    ).toBeVisible();
    const invoice = await latestEmail(email, /receipt|invoice|payment/i);
    expect(invoice).toContain(E2E_COURSE.title);
  });

  await test.step('watch the lecture', async () => {
    await page.goto(`${URLS.learn}/courses/${E2E_COURSE.slug}`);
    await page
      .getByRole('link', { name: /Section 14 — the transaction value/ })
      .first()
      .click();
    await page.getByLabel('Playback speed').selectOption('1.5');
    await page.getByRole('button', { name: 'Play' }).first().click();
    // 20 seconds at 1.5× is about 14 seconds of real time, reported in 10-second heartbeats.
    await expect(page.getByRole('button', { name: /^Take the test$/ })).toBeEnabled({
      timeout: 60_000,
    });
  });

  await test.step('pass the test', async () => {
    await page.getByRole('button', { name: /^Take the test$/ }).click();
    for (let q = 1; q <= 3; q++) {
      // Options are shuffled and lettered ("D Right answer 5"); answered questions stay on the page.
      const question = page.getByRole('group', { name: new RegExp(`^Question ${q} of 3`) });
      await question.getByRole('radio', { name: /Right answer/ }).check();
      await question.getByRole('button', { name: 'Submit answer' }).click();
      // Each answered question moves into the review list with its feedback.
      await expect(
        page.getByRole('listitem').filter({ hasText: /Correct — your answer/ }),
      ).toHaveCount(q);
    }
    await expect(page.getByText('3 of 3 — passed')).toBeVisible();
  });

  let verifyUrl = '';
  await test.step('confirm the name and receive the certificate', async () => {
    await page.goto(`${URLS.learn}/certificates`);
    await expect(page.getByText(`You have completed`)).toBeVisible();
    await page.getByRole('button', { name: 'Review and confirm' }).click();
    await expect(page.getByRole('dialog')).toContainText('Meenakshi Sundaram');
    await page.getByRole('button', { name: 'Confirm and issue' }).click();
    const download = page.getByRole('link', { name: 'Download PDF' });
    await expect(download).toBeVisible();
    const pdf = await page.request.get(
      new URL((await download.getAttribute('href'))!, page.url()).toString(),
    );
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()['content-type']).toBe('application/pdf');
    expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');
    verifyUrl = (await page.getByRole('link', { name: 'Verification page' }).getAttribute('href'))!;
    expect(verifyUrl.startsWith(URLS.site)).toBe(true);
    const mail = await latestEmail(email, /certificate/i);
    expect(mail).toContain(E2E_COURSE.title);
  });

  await test.step('anyone can verify it on the public site', async () => {
    await page.goto(verifyUrl);
    await expect(page.getByText('Meenakshi Sundaram')).toBeVisible();
    await expect(page.getByText(E2E_COURSE.title)).toBeVisible();
    await expect(page.getByText('This certificate is valid')).toBeVisible();
  });

  expect(problems, problems.join('\n')).toEqual([]);
});

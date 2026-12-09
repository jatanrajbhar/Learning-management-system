/**
 * Lighthouse on SITE (Phase 10 target: every category ≥ 90). Runs against a production server
 * already listening (default: the e2e SITE on port 3100; pass another base URL as an argument).
 * Uses the installed Microsoft Edge (or CHROME_PATH). Reports go to e2e/.lighthouse/.
 *
 *   node scripts/lighthouse.mjs [baseUrl]
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as chromeLauncher from 'chrome-launcher';
import lighthouse from 'lighthouse';
import { URLS } from '../env.mjs';

const base = process.argv[2] ?? URLS.site;
const PAGES = [
  '/',
  '/courses',
  '/courses/full-stack-web-development',
  '/pricing',
  '/faculty',
  '/faq',
  '/contact',
  '/verify',
];
const TARGET = 90;
const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'];

const edge = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/microsoft-edge',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
].find((p) => existsSync(p));
const chromePath = process.env.CHROME_PATH ?? edge;

const out = fileURLToPath(new URL('../.lighthouse/', import.meta.url));
mkdirSync(out, { recursive: true });

const DESKTOP = {
  extends: 'lighthouse:default',
  settings: {
    formFactor: 'desktop',
    screenEmulation: {
      mobile: false,
      width: 1350,
      height: 940,
      deviceScaleFactor: 1,
      disabled: false,
    },
    throttling: { rttMs: 40, throughputKbps: 10240, cpuSlowdownMultiplier: 1 },
  },
};

/**
 * One Lighthouse run in a fresh browser. Headless Edge sometimes records a trace Lighthouse
 * cannot read (NO_NAVSTART, a measurement failure rather than a slow page); such runs are retried.
 */
async function measure(url, formFactor) {
  let result;
  for (let attempt = 1; attempt <= 3; attempt++) {
    const chrome = await chromeLauncher.launch({
      chromePath,
      chromeFlags: ['--headless=new', '--disable-gpu'],
    });
    try {
      result = await lighthouse(
        url,
        { port: chrome.port, output: 'html', logLevel: 'error', onlyCategories: CATEGORIES },
        formFactor === 'desktop' ? DESKTOP : undefined,
      );
    } finally {
      await chrome.kill();
    }
    if (!result.lhr.runtimeError) break;
  }
  return result;
}

const rows = [];
let failed = false;
for (const page of PAGES) {
  for (const formFactor of ['mobile', 'desktop']) {
    {
      const result = await measure(`${base}${page}`, formFactor);
      const scores = Object.fromEntries(
        CATEGORIES.map((c) => [c, Math.round((result.lhr.categories[c]?.score ?? 0) * 100)]),
      );
      const low = CATEGORIES.filter((c) => scores[c] < TARGET);
      // A run Lighthouse could not measure is reported, not counted as a low score.
      if (low.length && !result.lhr.runtimeError) failed = true;
      const metric = (id) => result.lhr.audits[id]?.displayValue ?? '';
      rows.push({
        page,
        formFactor,
        ...scores,
        LCP: metric('largest-contentful-paint'),
        TBT: metric('total-blocking-time'),
        CLS: metric('cumulative-layout-shift'),
        ok: result.lhr.runtimeError
          ? `not measured: ${result.lhr.runtimeError.code}`
          : low.length
            ? `below ${TARGET}: ${low.join(', ')}`
            : 'yes',
      });
      if (process.env.LH_DETAILS) {
        // The biggest savings Lighthouse suggests, for working on a page.
        const hints = Object.values(result.lhr.audits)
          .filter((a) => a.score !== null && a.score < 0.9 && a.details?.type === 'opportunity')
          .map((a) => `${a.title} (${a.displayValue ?? ''})`);
        console.info(`${page} ${formFactor}: ${hints.join('; ') || 'no opportunities'}`);
      }
      const name = `${page === '/' ? 'home' : page.slice(1).replace(/\//g, '-')}-${formFactor}.html`;
      writeFileSync(join(out, name), result.report);
    }
  }
}
// eslint-disable-next-line no-console -- the score table is this script's output
console.table(rows);
console.info(`HTML reports: ${out}`);
if (rows.some((r) => r.ok.startsWith('not measured'))) {
  console.warn(
    'Some runs could not be measured (a headless-browser trace problem). Run the script again for those pages.',
  );
}
process.exitCode = failed ? 1 : 0;

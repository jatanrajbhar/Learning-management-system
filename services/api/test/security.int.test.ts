import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PUBLIC_READS_PER_MINUTE } from '../src/security/public-rate-limit.middleware.js';
import { browser, createHarness, LEARN_ORIGIN, resetState, type Harness } from './harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(() => h.close());
beforeEach(() => resetState(h));

describe('security headers (SPEC §4)', () => {
  it('every API response forbids sniffing, framing and page content', async () => {
    for (const path of ['/health', '/v1/public/courses', '/v1/auth/me']) {
      const res = await browser(h).get(path);
      expect(res.headers['x-content-type-options'], path).toBe('nosniff');
      expect(res.headers['x-frame-options'], path).toBe('DENY');
      expect(res.headers['content-security-policy'], path).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      );
      expect(res.headers['referrer-policy'], path).toBe('no-referrer');
      expect(res.headers['x-powered-by'], path).toBeUndefined();
    }
  });

  it('personal responses are never stored by shared caches', async () => {
    expect((await browser(h).get('/v1/auth/me')).headers['cache-control']).toBe(
      'private, no-store',
    );
    expect((await browser(h).get('/v1/public/courses')).headers['cache-control']).not.toBe(
      'private, no-store',
    );
  });

  it('rejects cross-site state changes (CSRF) from an unknown origin', async () => {
    const res = await browser(h, 'https://evil.example').post('/v1/auth/login', {
      email: 'a@b.c',
      password: 'x',
    });
    expect(res.status).toBe(403);
    expect(
      (await browser(h, LEARN_ORIGIN).post('/v1/auth/login', { email: 'a@b.c', password: 'x' }))
        .status,
    ).not.toBe(403);
  });
});

describe('rate limits on public reads', () => {
  it(`allows ${PUBLIC_READS_PER_MINUTE} public reads a minute per address, then answers 429 with Retry-After`, async () => {
    const b = browser(h);
    expect((await b.get('/v1/public/faqs')).status).toBe(200);
    // Fill the bucket directly rather than sending hundreds of requests.
    const [key] = await h.redis.client.keys('rl:public:ip:*');
    await h.redis.client.set(key!, String(PUBLIC_READS_PER_MINUTE), 'KEEPTTL');
    const limited = await b.get('/v1/public/faqs');
    expect(limited.status).toBe(429);
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect(limited.body.code).toBe('rate_limited');
    // Signed-in and admin routes are not counted against this limit.
    expect((await b.get('/v1/auth/me')).status).toBe(401);
  });
});

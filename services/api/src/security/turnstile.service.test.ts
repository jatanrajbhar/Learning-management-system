import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiEnv } from '@codeforge/validation';
import { TurnstileService } from './turnstile.service.js';

const env = (secret?: string) => ({ TURNSTILE_SECRET_KEY: secret }) as ApiEnv;

afterEach(() => vi.unstubAllGlobals());

describe('TurnstileService', () => {
  it('skips the check when no secret is configured (development only)', async () => {
    await expect(
      new TurnstileService(env()).assertHuman(undefined, '1.2.3.4'),
    ).resolves.toBeUndefined();
  });

  it('requires a token when a secret is configured', async () => {
    await expect(
      new TurnstileService(env('secret')).assertHuman(undefined, '1.2.3.4'),
    ).rejects.toMatchObject({
      response: { code: 'human_check_failed' },
    });
  });

  it('accepts a token Cloudflare confirms and sends the client IP', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ success: true })));
    vi.stubGlobal('fetch', fetchMock);
    await new TurnstileService(env('secret')).assertHuman('token', '1.2.3.4');
    const body = (fetchMock.mock.calls[0] as unknown as [string, { body: URLSearchParams }])[1]
      .body;
    expect(body.get('remoteip')).toBe('1.2.3.4');
    expect(body.get('response')).toBe('token');
  });

  it('rejects a token Cloudflare refuses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }),
          ),
      ),
    );
    await expect(
      new TurnstileService(env('secret')).assertHuman('bad', '1.2.3.4'),
    ).rejects.toBeDefined();
  });

  it('fails closed when Cloudflare cannot be reached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network down');
      }),
    );
    await expect(
      new TurnstileService(env('secret')).assertHuman('token', '1.2.3.4'),
    ).rejects.toBeDefined();
  });
});

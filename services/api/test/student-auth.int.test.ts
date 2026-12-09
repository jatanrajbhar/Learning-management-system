import type { ApiEnv } from '@codeforge/validation';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sha256Hex } from '../src/common/crypto.js';
import { API_ENV } from '../src/config/env.js';
import {
  browser,
  cookieFrom,
  createHarness,
  resetState,
  STUDENT,
  tokenFromEmail,
  type Harness,
} from './harness.js';

let h: Harness;

beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});
beforeEach(async () => {
  await resetState(h);
});

async function register(overrides: Record<string, unknown> = {}, b = browser(h)) {
  const res = await b.post('/v1/auth/register', { ...STUDENT, ...overrides });
  return { res, b };
}

async function sessionTtlSeconds(): Promise<number[]> {
  const keys = await h.redis.client.keys('sess:student:*');
  return Promise.all(keys.map((k) => h.redis.client.ttl(k)));
}

// ---------------------------------------------------------------------------
describe('registration', () => {
  it('creates the account, records consent, signs in with a browser-session cookie and emails a verification link', async () => {
    const { res, b } = await register({ marketingOptIn: true });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({
      email: 'aditi.rao@example.com',
      mobile: '+919820000001',
      emailVerified: false,
    });
    expect(res.body.user.referralCode).toMatch(/^[23456789A-HJKMNP-Z]{8}$/);
    expect(res.body.user).not.toHaveProperty('passwordHash');

    const cookie = cookieFrom(res, 'codeforge_session');
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).not.toMatch(/Max-Age|Expires/i);

    const user = await h.prisma.user.findUniqueOrThrow({
      where: { email: STUDENT.email },
      include: { consents: { include: { documentVersion: true } } },
    });
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    const consents = Object.fromEntries(user.consents.map((c) => [c.purpose, c]));
    // Consent is tied to the latest version of each policy.
    expect(consents.TERMS?.documentVersion?.version).toBe(2);
    expect(consents.PRIVACY?.documentVersion?.version).toBe(2);
    expect(consents.MARKETING_EMAIL?.granted).toBe(true);
    expect(consents.TERMS?.ipAddress).toBeTruthy();

    const [email] = h.mail.to(STUDENT.email);
    expect(email?.subject).toBe('Confirm your email address');
    expect(email?.text).toContain('http://localhost:3001/verify-email?token=');

    const me = await b.get('/v1/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.session.rememberMe).toBe(false);
  });

  it('captures a valid referral code and flags a referee with the same mobile number', async () => {
    const { res: first } = await register();
    const code = first.body.user.referralCode as string;

    const { res } = await register(
      {
        email: 'rahul.mehta@example.com',
        fullName: 'Rahul Mehta',
        referralCode: code.toLowerCase(),
      },
      browser(h),
    );
    expect(res.status).toBe(201);
    const referral = await h.prisma.referral.findFirstOrThrow({
      include: { referee: true, referrer: true },
    });
    expect(referral.referrer.email).toBe(STUDENT.email);
    expect(referral.referee.email).toBe('rahul.mehta@example.com');
    expect(referral.codeUsed).toBe(code);
    expect(referral.status).toBe('REGISTERED');
    // Same mobile as the referrer.
    expect(referral.flagged).toBe(true);
    expect(referral.flagReasons).toContain('same_mobile_as_referrer');
  });

  it('flags a referee registering from the referrer’s device', async () => {
    const shared = browser(h);
    const { res: first } = await register({}, shared);
    await shared.post('/v1/auth/logout');
    await register(
      {
        email: 'rahul.mehta@example.com',
        fullName: 'Rahul Mehta',
        mobile: '9820000002',
        referralCode: first.body.user.referralCode,
      },
      shared,
    );
    const referral = await h.prisma.referral.findFirstOrThrow();
    expect(referral.flagReasons).toEqual(['same_device_as_referrer']);
  });

  it('rejects an unknown referral code with a field error', async () => {
    const { res } = await register({ referralCode: 'ZZZZZZZZ' });
    expect(res.status).toBe(400);
    expect(res.body.fieldErrors.referralCode).toMatch(/not valid/);
    expect(await h.prisma.user.count()).toBe(0);
  });

  it('rejects a duplicate email', async () => {
    await register();
    const { res } = await register({}, browser(h));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('email_taken');
  });

  it('returns field errors for invalid input', async () => {
    const { res } = await register({
      mobile: '12345',
      acceptTerms: false,
      password: 'short',
      stateCode: '99',
    });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.fieldErrors).sort()).toEqual([
      'acceptTerms',
      'mobile',
      'password',
      'stateCode',
    ]);
  });

  it('requires the human check', async () => {
    const { res } = await register({ turnstileToken: 'fail' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('human_check_failed');
  });
});

// ---------------------------------------------------------------------------
describe('email verification', () => {
  it('treats the address as confirmed in DEMO_MODE, where no email is sent', async () => {
    const env = h.app.get<ApiEnv>(API_ENV);
    env.DEMO_MODE = true;
    try {
      const { res } = await register();
      expect(res.status).toBe(201);
      expect(res.body.user.emailVerified).toBe(true);
      expect(h.mail.to(STUDENT.email)).toHaveLength(0);
    } finally {
      env.DEMO_MODE = false;
    }
  });

  it('verifies with the emailed link, once', async () => {
    const { b } = await register();
    const token = tokenFromEmail(h.mail.to(STUDENT.email)[0]!.text, '/verify-email');

    expect((await b.post('/v1/auth/verify-email', { token })).status).toBe(200);
    expect((await b.get('/v1/auth/me')).body.user.emailVerified).toBe(true);
    const again = await b.post('/v1/auth/verify-email', { token });
    expect(again.status).toBe(400);
    expect(again.body.code).toBe('invalid_token');
  });

  it('rejects an expired link', async () => {
    const { b } = await register();
    const token = tokenFromEmail(h.mail.to(STUDENT.email)[0]!.text, '/verify-email');
    await h.prisma.authToken.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await b.post('/v1/auth/verify-email', { token })).status).toBe(400);
  });

  it('resends the link to a signed-in student, with a limit', async () => {
    const { b } = await register();
    for (let i = 0; i < 3; i++)
      expect((await b.post('/v1/auth/verify-email/resend')).status).toBe(202);
    expect((await b.post('/v1/auth/verify-email/resend')).status).toBe(429);
    expect(h.mail.to(STUDENT.email)).toHaveLength(4);
    expect((await browser(h).post('/v1/auth/verify-email/resend')).status).toBe(401);
  });
});

// ---------------------------------------------------------------------------
describe('login and sessions', () => {
  beforeEach(async () => {
    const { b } = await register();
    await b.post('/v1/auth/logout');
    h.mail.clear();
  });

  const login = (b = browser(h), body: Record<string, unknown> = {}) =>
    b.post('/v1/auth/login', { email: STUDENT.email, password: STUDENT.password, ...body });

  it('"Remember me" gives a 30-day persistent cookie and session', async () => {
    const res = await login(browser(h), { rememberMe: true });
    expect(res.status).toBe(200);
    expect(cookieFrom(res, 'codeforge_session')).toMatch(/Max-Age=2592000/);
    const [ttl] = await sessionTtlSeconds();
    expect(ttl).toBeGreaterThan(29 * 86400);
  });

  it('without "Remember me" the cookie ends with the browser and the session idles out after 12 hours', async () => {
    const b = browser(h);
    const res = await login(b);
    expect(cookieFrom(res, 'codeforge_session')).not.toMatch(/Max-Age|Expires/i);
    const [ttl] = await sessionTtlSeconds();
    expect(ttl).toBeGreaterThan(12 * 3600 - 60);
    expect(ttl).toBeLessThanOrEqual(12 * 3600);

    // Simulate 12 idle hours: the Redis key expires.
    await h.redis.client.del(await h.redis.client.keys('sess:student:*'));
    const me = await b.get('/v1/auth/me');
    expect(me.status).toBe(401);
    expect(me.body.code).toBe('session_expired');
    expect(cookieFrom(me, 'codeforge_session')).toMatch(/Expires=Thu, 01 Jan 1970/);
  });

  it('ends a session at its absolute expiry and records the revocation', async () => {
    const b = browser(h);
    await login(b, { rememberMe: true });
    const [key] = await h.redis.client.keys('sess:student:*');
    const data = JSON.parse((await h.redis.client.get(key!))!);
    await h.redis.client.set(key!, JSON.stringify({ ...data, expiresAt: Date.now() - 1 }));
    expect((await b.get('/v1/auth/me')).status).toBe(401);
    const row = await h.prisma.userSession.findFirstOrThrow({
      where: { revokedReason: 'expired' },
    });
    expect(row.revokedAt).not.toBeNull();
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrong = await login(browser(h), { password: 'not-the-password' });
    const unknown = await login(browser(h), { email: 'nobody@example.com' });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
    expect(wrong.body.message).toBe('The email or password is incorrect.');
  });

  it('locks the account for 15 minutes after five failed attempts, even with the right password', async () => {
    for (let i = 0; i < 5; i++)
      expect((await login(browser(h), { password: 'wrong-password' })).status).toBe(401);
    const locked = await login(browser(h));
    expect(locked.status).toBe(429);
    expect(locked.headers['retry-after']).toBeDefined();
    expect(locked.body.retryAfterSeconds).toBeGreaterThan(14 * 60);
    const events = await h.prisma.loginEvent.groupBy({ by: ['outcome'], _count: true });
    expect(Object.fromEntries(events.map((e) => [e.outcome, e._count]))).toMatchObject({
      BAD_CREDENTIALS: 5,
      RATE_LIMITED: 1,
    });
  });

  it('refuses a blocked student', async () => {
    await h.prisma.user.update({ where: { email: STUDENT.email }, data: { status: 'BLOCKED' } });
    const res = await login();
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('account_blocked');
  });

  it('signs out an existing session when a blocked student uses it', async () => {
    const b = browser(h);
    await login(b);
    await h.prisma.user.update({ where: { email: STUDENT.email }, data: { status: 'BLOCKED' } });
    expect((await b.get('/v1/auth/me')).status).toBe(401);
  });

  it('logout revokes the session', async () => {
    const b = browser(h);
    await login(b);
    expect((await b.post('/v1/auth/logout')).status).toBe(204);
    expect((await b.get('/v1/auth/me')).status).toBe(401);
    expect(await h.prisma.userSession.count({ where: { revokedReason: 'logout' } })).toBe(2);
  });
});

// ---------------------------------------------------------------------------
describe('device limit and new-device email', () => {
  let registeredOn: ReturnType<typeof browser>;
  beforeEach(async () => {
    ({ b: registeredOn } = await register());
    h.mail.clear();
  });

  const login = (b: ReturnType<typeof browser>) =>
    b.post('/v1/auth/login', { email: STUDENT.email, password: STUDENT.password });

  it('with the default limit of 1, a new login signs out the oldest session and emails the student', async () => {
    const laptop = browser(h);
    await login(laptop);
    expect((await laptop.get('/v1/auth/me')).status).toBe(200);
    h.mail.clear();

    const phone = browser(h, undefined, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari/604.1');
    const res = await login(phone);
    expect(res.body.signedOutElsewhere).toBe(1);
    expect((await phone.get('/v1/auth/me')).status).toBe(200);
    expect((await laptop.get('/v1/auth/me')).status).toBe(401);

    const emails = h.mail.to(STUDENT.email);
    expect(emails).toHaveLength(1);
    expect(emails[0]!.subject).toBe('New sign-in to your account');
    expect(emails[0]!.text).toContain('Safari on iOS');
    expect(emails[0]!.text).toContain('your earlier session was signed out');
  });

  it('respects a higher limit set by the admin', async () => {
    await h.prisma.setting.create({ data: { key: 'auth.maxActiveSessions', value: 2 } });
    const a = browser(h);
    const b = browser(h);
    await login(a);
    await login(b);
    expect((await a.get('/v1/auth/me')).status).toBe(200);
    expect((await b.get('/v1/auth/me')).status).toBe(200);
  });

  it('does not email for a returning device, but does for a new one', async () => {
    await h.prisma.setting.create({ data: { key: 'auth.maxActiveSessions', value: 5 } });
    // The browser used to register keeps its device cookie: a known device, no email.
    await registeredOn.post('/v1/auth/logout');
    expect((await login(registeredOn)).status).toBe(200);
    expect(h.mail.to(STUDENT.email)).toHaveLength(0);

    // A different device: new-sign-in email, with no "signed out" sentence (limit not reached).
    await login(browser(h, undefined, 'Mozilla/5.0 (Macintosh; Mac OS X 15_0) Firefox/140.0'));
    const emails = h.mail.to(STUDENT.email);
    expect(emails.map((m) => m.subject)).toEqual(['New sign-in to your account']);
    expect(emails[0]!.text).toContain('Firefox on macOS');
    expect(emails[0]!.text).not.toContain('signed out.');
  });
});

// ---------------------------------------------------------------------------
describe('forgot and reset password', () => {
  beforeEach(async () => {
    await register();
    h.mail.clear();
  });

  const forgot = (email: string) =>
    browser(h).post('/v1/auth/forgot-password', { email, turnstileToken: 'ok' });

  it('responds identically whether or not the account exists', async () => {
    const known = await forgot(STUDENT.email);
    const unknown = await forgot('nobody@example.com');
    expect(known.status).toBe(202);
    expect(unknown.status).toBe(202);
    expect(known.body.message.replace(STUDENT.email, 'X')).toBe(
      unknown.body.message.replace('nobody@example.com', 'X'),
    );
    expect(h.mail.messages).toHaveLength(1);
    expect(h.mail.messages[0]!.to).toBe(STUDENT.email);
    expect(h.mail.messages[0]!.text).toContain('expires in 30 minutes');
  });

  it('stores only a hash of the 30-minute single-use token', async () => {
    await forgot(STUDENT.email);
    const token = tokenFromEmail(h.mail.messages[0]!.text, '/reset-password');
    const row = await h.prisma.authToken.findFirstOrThrow({ where: { type: 'PASSWORD_RESET' } });
    expect(row.tokenHash).toBe(sha256Hex(token));
    expect(row.tokenHash).not.toContain(token);
    const minutes = (row.expiresAt.getTime() - row.createdAt.getTime()) / 60_000;
    expect(minutes).toBeCloseTo(30, 0);
  });

  it('resets the password, revokes every session, and the link works only once', async () => {
    const signedIn = browser(h);
    await signedIn.post('/v1/auth/login', {
      email: STUDENT.email,
      password: STUDENT.password,
      rememberMe: true,
    });
    h.mail.clear(); // that login sent a legitimate "new sign-in" email
    await forgot(STUDENT.email);
    const token = tokenFromEmail(h.mail.messages[0]!.text, '/reset-password');

    expect((await browser(h).post('/v1/auth/reset-password/check', { token })).body.valid).toBe(
      true,
    );
    const reset = await browser(h).post('/v1/auth/reset-password', {
      token,
      password: 'New-Event-Loop-2026',
    });
    expect(reset.status).toBe(200);

    expect((await signedIn.get('/v1/auth/me')).status).toBe(401);
    expect(await h.prisma.userSession.count({ where: { revokedAt: null } })).toBe(0);
    expect(h.mail.to(STUDENT.email).map((m) => m.subject)).toContain('Your password was changed');

    const reuse = await browser(h).post('/v1/auth/reset-password', {
      token,
      password: 'Another-Password-123',
    });
    expect(reuse.status).toBe(400);
    expect(reuse.body.code).toBe('invalid_token');

    const oldPassword = await browser(h).post('/v1/auth/login', {
      email: STUDENT.email,
      password: STUDENT.password,
    });
    expect(oldPassword.status).toBe(401);
    const newPassword = await browser(h).post('/v1/auth/login', {
      email: STUDENT.email,
      password: 'New-Event-Loop-2026',
    });
    expect(newPassword.status).toBe(200);
  });

  it('rejects an expired link and replaces older links when a new one is requested', async () => {
    await forgot(STUDENT.email);
    const first = tokenFromEmail(h.mail.messages[0]!.text, '/reset-password');
    await forgot(STUDENT.email);
    const second = tokenFromEmail(h.mail.messages[1]!.text, '/reset-password');

    expect(
      (await browser(h).post('/v1/auth/reset-password/check', { token: first })).body.valid,
    ).toBe(false);
    await h.prisma.authToken.updateMany({
      where: { usedAt: null },
      data: { expiresAt: new Date(Date.now() - 1) },
    });
    const expired = await browser(h).post('/v1/auth/reset-password', {
      token: second,
      password: 'New-Password-2026',
    });
    expect(expired.status).toBe(400);
  });

  it('sends at most three reset emails per hour for one address, without changing the response', async () => {
    for (let i = 0; i < 4; i++) expect((await forgot(STUDENT.email)).status).toBe(202);
    expect(h.mail.to(STUDENT.email)).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------
describe('change password and active sessions', () => {
  it('requires the current password and signs out other sessions only', async () => {
    await h.prisma.setting.create({ data: { key: 'auth.maxActiveSessions', value: 3 } });
    const { b: current } = await register();
    const other = browser(h);
    await other.post('/v1/auth/login', { email: STUDENT.email, password: STUDENT.password });

    const wrong = await current.post('/v1/auth/change-password', {
      currentPassword: 'nope',
      newPassword: 'Brand-New-Password-1',
    });
    expect(wrong.status).toBe(400);
    expect(wrong.body.fieldErrors.currentPassword).toBeDefined();

    const ok = await current.post('/v1/auth/change-password', {
      currentPassword: STUDENT.password,
      newPassword: 'Brand-New-Password-1',
    });
    expect(ok.body.signedOut).toBe(1);
    expect((await current.get('/v1/auth/me')).status).toBe(200);
    expect((await other.get('/v1/auth/me')).status).toBe(401);
  });

  it('lists sessions and signs out everywhere else', async () => {
    await h.prisma.setting.create({ data: { key: 'auth.maxActiveSessions', value: 3 } });
    const { b: current } = await register();
    const other = browser(h);
    await other.post('/v1/auth/login', { email: STUDENT.email, password: STUDENT.password });

    const list = await current.get('/v1/auth/sessions');
    expect(list.body.sessions).toHaveLength(2);
    expect(list.body.sessions.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
    expect(list.body.sessions[0].device).toBe('Chrome on Windows');

    expect((await current.post('/v1/auth/sessions/sign-out-others')).body.signedOut).toBe(1);
    expect((await other.get('/v1/auth/me')).status).toBe(401);
    expect((await current.get('/v1/auth/me')).status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
describe('cross-site request protection', () => {
  it('rejects a state-changing request from another origin', async () => {
    const res = await browser(h, 'https://evil.example').post('/v1/auth/register', STUDENT);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('csrf_rejected');
  });

  it('rejects a cookie-bearing request with no Origin from a cross-site context', async () => {
    const { b } = await register();
    const res = await b.agent.post('/v1/auth/logout').set('Sec-Fetch-Site', 'cross-site');
    expect(res.status).toBe(403);
  });
});

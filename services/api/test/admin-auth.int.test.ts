import { Controller, Get, UseGuards } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AdminAuthGuard, RequirePermissions } from '../src/admin-auth/admin-auth.guard.js';
import { AdminAuthModule } from '../src/admin-auth/admin-auth.module.js';
import { API_ENV } from '../src/config/env.js';
import { totp } from '../src/security/totp.js';
import type { ApiEnv } from '@codeforge/validation';
import {
  ADMIN_ORIGIN,
  browser,
  cookieFrom,
  createAdmin,
  createHarness,
  resetState,
  type Harness,
} from './harness.js';

/** Test-only routes protected like real admin endpoints will be. */
@Controller('test-admin')
@UseGuards(AdminAuthGuard)
class ProbeController {
  @Get('any')
  any() {
    return { ok: true };
  }

  @Get('courses-write')
  @RequirePermissions('courses.write')
  coursesWrite() {
    return { ok: true };
  }
}

let h: Harness;
beforeAll(async () => {
  h = await createHarness({ imports: [AdminAuthModule], controllers: [ProbeController] });
});
afterAll(async () => {
  await h.close();
});

const PASSWORD = 'Staff-Password-2026';
const SUPER = {
  email: 'admin@codeforge.local',
  password: PASSWORD,
  role: 'Super Admin',
  permissions: ['*'],
};
const SUPPORT = {
  email: 'support@codeforge.local',
  password: PASSWORD,
  role: 'Support',
  permissions: ['students.read', 'enquiries.*'],
};

const adminBrowser = () => browser(h, ADMIN_ORIGIN);

/** Password step + TOTP enrolment; returns the browser and the enrolled secret. */
async function enrol(account = SUPER) {
  const b = adminBrowser();
  const login = await b.post('/v1/admin/auth/login', {
    email: account.email,
    password: account.password,
  });
  expect(login.body.next).toBe('enrol');
  const setup = await b.get('/v1/admin/auth/totp/setup');
  const secret = setup.body.secret as string;
  const res = await b.post('/v1/admin/auth/totp/enrol', { code: totp(secret, Date.now()) });
  expect(res.status).toBe(200);
  return { b, secret, recoveryCodes: res.body.recoveryCodes as string[] };
}

beforeEach(async () => {
  await resetState(h);
  await createAdmin(h, SUPER);
});

describe('password step', () => {
  it('rejects a wrong password and an unknown account with the same message', async () => {
    const wrong = await adminBrowser().post('/v1/admin/auth/login', {
      email: SUPER.email,
      password: 'nope',
    });
    const unknown = await adminBrowser().post('/v1/admin/auth/login', {
      email: 'x@codeforge.local',
      password: 'nope',
    });
    expect(wrong.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it('locks after five failed passwords', async () => {
    for (let i = 0; i < 5; i++)
      await adminBrowser().post('/v1/admin/auth/login', { email: SUPER.email, password: 'x' });
    const res = await adminBrowser().post('/v1/admin/auth/login', {
      email: SUPER.email,
      password: PASSWORD,
    });
    expect(res.status).toBe(429);
  });

  it('refuses a disabled staff account', async () => {
    await createAdmin(h, { ...SUPPORT, status: 'DISABLED' });
    const res = await adminBrowser().post('/v1/admin/auth/login', {
      email: SUPPORT.email,
      password: PASSWORD,
    });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('account_disabled');
  });
});

describe('mandatory TOTP', () => {
  it('blocks every admin route until two-factor is set up', async () => {
    const b = adminBrowser();
    await b.post('/v1/admin/auth/login', { email: SUPER.email, password: PASSWORD });
    const me = await b.get('/v1/admin/auth/me');
    expect(me.body.mfa).toBe('enrol');
    expect(me.body.admin.permissions).toEqual([]);
    const probe = await b.get('/v1/test-admin/any');
    expect(probe.status).toBe(401);
    expect(probe.body.code).toBe('totp_enrolment_required');
  });

  it('enrols with a confirmed code, stores the secret encrypted, and issues ten recovery codes', async () => {
    const b = adminBrowser();
    const login = await b.post('/v1/admin/auth/login', { email: SUPER.email, password: PASSWORD });
    const pendingCookie = cookieFrom(login, 'codeforge_admin');
    const setup = await b.get('/v1/admin/auth/totp/setup');
    expect(setup.body.otpauthUrl).toMatch(
      /^otpauth:\/\/totp\/Webwright%20Academy%3Aadmin%40codeforge\.local\?secret=/,
    );
    // Re-opening setup shows the same secret (the QR code does not change under the user).
    expect((await b.get('/v1/admin/auth/totp/setup')).body.secret).toBe(setup.body.secret);

    const wrong = await b.post('/v1/admin/auth/totp/enrol', { code: '000000' });
    expect(wrong.status).toBe(400);

    const ok = await b.post('/v1/admin/auth/totp/enrol', {
      code: totp(setup.body.secret, Date.now()),
    });
    expect(ok.status).toBe(200);
    expect(ok.body.recoveryCodes).toHaveLength(10);
    // Session is rotated when sign-in completes.
    expect(cookieFrom(ok, 'codeforge_admin')).not.toBe(pendingCookie);

    const admin = await h.prisma.adminUser.findUniqueOrThrow({ where: { email: SUPER.email } });
    expect(admin.totpEnabledAt).not.toBeNull();
    expect(admin.totpSecretEnc).toMatch(/^v1\./);
    expect(admin.totpSecretEnc).not.toContain(setup.body.secret);
    expect(admin.recoveryCodeHashes).toHaveLength(10);

    const me = await b.get('/v1/admin/auth/me');
    expect(me.body).toMatchObject({
      mfa: 'complete',
      admin: { role: 'Super Admin', permissions: ['*'] },
    });
    expect((await b.get('/v1/test-admin/any')).status).toBe(200);
    expect(await h.prisma.auditLog.count({ where: { action: 'auth.totp_enrolled' } })).toBe(1);
  });

  it('the pre-two-factor session token cannot be used after sign-in completes', async () => {
    const b = adminBrowser();
    const login = await b.post('/v1/admin/auth/login', { email: SUPER.email, password: PASSWORD });
    const pending = cookieFrom(login, 'codeforge_admin')!.split(';')[0]!;
    const setup = await b.get('/v1/admin/auth/totp/setup');
    await b.post('/v1/admin/auth/totp/enrol', { code: totp(setup.body.secret, Date.now()) });

    const reuse = await adminBrowser().agent.get('/v1/admin/auth/me').set('Cookie', pending);
    expect(reuse.status).toBe(401);
  });

  it('later sign-ins require a TOTP code, and a code cannot be replayed', async () => {
    const { secret } = await enrol();
    const nextStepCode = totp(secret, Date.now() + 30_000);

    const b = adminBrowser();
    const login = await b.post('/v1/admin/auth/login', { email: SUPER.email, password: PASSWORD });
    expect(login.body.next).toBe('totp');
    expect((await b.get('/v1/test-admin/any')).body.code).toBe('totp_required');
    expect((await b.post('/v1/admin/auth/totp/verify', { code: nextStepCode })).status).toBe(200);
    expect((await b.get('/v1/test-admin/any')).status).toBe(200);

    const replay = adminBrowser();
    await replay.post('/v1/admin/auth/login', { email: SUPER.email, password: PASSWORD });
    const res = await replay.post('/v1/admin/auth/totp/verify', { code: nextStepCode });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('invalid_code');
  });

  it('accepts each recovery code once', async () => {
    const { recoveryCodes } = await enrol();
    const first = adminBrowser();
    await first.post('/v1/admin/auth/login', { email: SUPER.email, password: PASSWORD });
    const ok = await first.post('/v1/admin/auth/totp/verify', {
      recoveryCode: recoveryCodes[0]!.toUpperCase(),
    });
    expect(ok.status).toBe(200);
    expect((await first.get('/v1/admin/auth/me')).body.admin.recoveryCodesRemaining).toBe(9);

    const second = adminBrowser();
    await second.post('/v1/admin/auth/login', { email: SUPER.email, password: PASSWORD });
    expect(
      (await second.post('/v1/admin/auth/totp/verify', { recoveryCode: recoveryCodes[0] })).status,
    ).toBe(400);
    expect(await h.prisma.auditLog.count({ where: { action: 'auth.recovery_code_used' } })).toBe(1);
  });

  it('ends the pending session after five wrong codes', async () => {
    await enrol();
    const b = adminBrowser();
    await b.post('/v1/admin/auth/login', { email: SUPER.email, password: PASSWORD });
    for (let i = 0; i < 4; i++)
      expect((await b.post('/v1/admin/auth/totp/verify', { code: '111111' })).status).toBe(400);
    const fifth = await b.post('/v1/admin/auth/totp/verify', { code: '111111' });
    expect(fifth.status).toBe(401);
    expect(fifth.body.code).toBe('too_many_codes');
    expect((await b.get('/v1/admin/auth/me')).status).toBe(401);
    expect(await h.prisma.loginEvent.count({ where: { outcome: 'TOTP_FAILED' } })).toBe(5);
  });

  it('does not let a pending session reach enrolment endpoints meant for another state', async () => {
    await enrol();
    const b = adminBrowser();
    await b.post('/v1/admin/auth/login', { email: SUPER.email, password: PASSWORD });
    // Already enrolled: cannot start a new enrolment to replace the secret.
    expect((await b.get('/v1/admin/auth/totp/setup')).status).toBe(401);
  });
});

describe('roles and permissions', () => {
  it('enforces role permissions on the server', async () => {
    await createAdmin(h, SUPPORT);
    const { b: support } = await enrol(SUPPORT);
    expect((await support.get('/v1/test-admin/any')).status).toBe(200);
    const denied = await support.get('/v1/test-admin/courses-write');
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe('forbidden');

    const { b: superAdmin } = await enrol(SUPER);
    expect((await superAdmin.get('/v1/test-admin/courses-write')).status).toBe(200);
  });

  it('signs a disabled admin out of an existing session', async () => {
    const { b } = await enrol();
    await h.prisma.adminUser.update({
      where: { email: SUPER.email },
      data: { status: 'DISABLED' },
    });
    expect((await b.get('/v1/test-admin/any')).status).toBe(401);
  });

  it('logout ends the admin session', async () => {
    const { b } = await enrol();
    expect((await b.post('/v1/admin/auth/logout')).status).toBe(204);
    expect((await b.get('/v1/admin/auth/me')).status).toBe(401);
  });
});

describe('two-factor switched off (ADMIN_REQUIRE_TOTP=false, development only)', () => {
  it('signs in with the password alone, records the sign-in and still enforces roles', async () => {
    const env = h.app.get<ApiEnv>(API_ENV);
    env.ADMIN_REQUIRE_TOTP = false;
    try {
      await createAdmin(h, SUPPORT);
      const b = adminBrowser();
      const login = await b.post('/v1/admin/auth/login', {
        email: SUPPORT.email,
        password: PASSWORD,
      });
      expect(login.status).toBe(200);
      expect(login.body.next).toBe('none');

      const me = await b.get('/v1/admin/auth/me');
      expect(me.body.mfa).toBe('complete');
      expect((await b.get('/v1/test-admin/any')).status).toBe(200);
      // Roles are still enforced without two-factor.
      expect((await b.get('/v1/test-admin/courses-write')).status).toBe(403);

      expect(await h.prisma.loginEvent.count({ where: { outcome: 'SUCCESS' } })).toBe(1);
      expect(await h.prisma.auditLog.count({ where: { action: 'auth.login' } })).toBe(1);

      // A wrong password is still refused.
      const wrong = await adminBrowser().post('/v1/admin/auth/login', {
        email: SUPPORT.email,
        password: 'wrong',
      });
      expect(wrong.status).toBe(401);
    } finally {
      env.ADMIN_REQUIRE_TOTP = true;
    }
  });
});

describe('IP allow-list', () => {
  it('blocks admin sign-in from addresses outside the list when one is configured', async () => {
    await h.prisma.setting.create({
      data: { key: 'security.adminIpAllowList', value: ['203.0.113.0/24'] },
    });
    h.settings.invalidate();
    const blocked = await adminBrowser().post('/v1/admin/auth/login', {
      email: SUPER.email,
      password: PASSWORD,
    });
    expect(blocked.status).toBe(403);
    expect(blocked.body.code).toBe('ip_not_allowed');

    const allowed = await adminBrowser()
      .agent.post('/v1/admin/auth/login')
      .set('Origin', ADMIN_ORIGIN)
      .set('X-Forwarded-For', '203.0.113.25')
      .send({ email: SUPER.email, password: PASSWORD });
    expect(allowed.status).toBe(200);
  });
});

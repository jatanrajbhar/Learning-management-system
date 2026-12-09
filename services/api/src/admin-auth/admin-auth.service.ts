import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import type { AdminLoginNext, ApiEnv } from '@codeforge/validation';
import { ApiError } from '../common/api-error.js';
import { sha256Hex } from '../common/crypto.js';
import type { ClientInfo } from '../common/http.js';
import { API_ENV } from '../config/env.js';
import type { AdminAuth } from '../common/request-context.js';
import { PrismaService } from '../database/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { PasswordService } from '../security/password.service.js';
import { RateLimitService } from '../security/rate-limit.service.js';
import { SecretBoxProvider } from '../security/secret-box.provider.js';
import {
  generateRecoveryCodes,
  generateTotpSecret,
  normaliseRecoveryCode,
  otpauthUrl,
  verifyTotp,
} from '../security/totp.js';
import { SettingsService } from '../settings/settings.service.js';
import { AdminSessionService } from './admin-session.service.js';
import { isIpAllowed } from './ip-allow-list.js';

const ISSUER = 'Webwright Academy';
const FAILURE_LIMIT = 5;
const FAILURE_WINDOW = 15 * 60;
/** Wrong codes allowed per pending session before the password step must be repeated. */
const TOTP_ATTEMPTS_PER_SESSION = 5;

const INVALID_CREDENTIALS = () =>
  new ApiError(
    HttpStatus.UNAUTHORIZED,
    'invalid_credentials',
    'The email or password is incorrect.',
  );

@Injectable()
export class AdminAuthService {
  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly passwords: PasswordService,
    private readonly sessions: AdminSessionService,
    private readonly rateLimits: RateLimitService,
    private readonly box: SecretBoxProvider,
    private readonly settings: SettingsService,
  ) {}

  /** Step 1: password. Returns a pending session and whether TOTP must be entered or set up. */
  async login(input: { email: string; password: string }, ctx: ClientInfo) {
    if (!isIpAllowed(ctx.ip, await this.settings.adminIpAllowList())) {
      throw ApiError.forbidden(
        'ip_not_allowed',
        'Admin access is not permitted from this network.',
      );
    }
    await this.rateLimits.enforce(`rl:admin-login:ip:${ctx.ip}`, 30, 15 * 60);
    const failuresKey = `rl:admin-login:fail:${input.email}`;
    const lock = await this.rateLimits.peek(failuresKey, FAILURE_LIMIT);
    if (!lock.allowed) {
      await this.recordLogin(null, input.email, 'RATE_LIMITED', ctx);
      throw ApiError.tooManyRequests(lock.retryAfterSeconds);
    }

    const admin = await this.prisma.adminUser.findUnique({ where: { email: input.email } });
    const ok = await this.passwords.verify(admin?.passwordHash, input.password);
    if (!admin || !ok) {
      await this.rateLimits.hit(failuresKey, FAILURE_LIMIT, FAILURE_WINDOW);
      await this.recordLogin(admin?.id ?? null, input.email, 'BAD_CREDENTIALS', ctx);
      throw INVALID_CREDENTIALS();
    }
    if (admin.status !== 'ACTIVE') {
      await this.recordLogin(admin.id, input.email, 'BLOCKED', ctx);
      throw ApiError.forbidden('account_disabled', 'This staff account is disabled.');
    }
    await this.rateLimits.reset(failuresKey);

    // Two-factor switched off (local development only — production refuses to boot this way).
    if (!this.env.ADMIN_REQUIRE_TOTP) {
      const { token, session } = await this.signIn(admin.id, admin.email, ctx);
      return { token, session, next: 'none' as AdminLoginNext };
    }

    const next: AdminLoginNext = admin.totpEnabledAt && admin.totpSecretEnc ? 'totp' : 'enrol';
    const { token, session } = await this.sessions.create({
      adminId: admin.id,
      mfa: next,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    return { token, session, next };
  }

  /** Enrolment: create (or re-show) the secret held in the pending session. */
  async setupTotp(auth: AdminAuth) {
    let secret: string;
    if (auth.session.pendingSecretSealed) {
      secret = this.box.open(auth.session.pendingSecretSealed);
    } else {
      secret = generateTotpSecret();
      auth.session.pendingSecretSealed = this.box.seal(secret);
      await this.sessions.save(auth.token, auth.session);
    }
    return {
      secret,
      otpauthUrl: otpauthUrl({ secret, account: auth.admin.email, issuer: ISSUER }),
    };
  }

  /** Enrolment: confirm the first code, store the secret, issue recovery codes, complete sign-in. */
  async enrolTotp(auth: AdminAuth, code: string, ctx: ClientInfo) {
    if (!auth.session.pendingSecretSealed) {
      throw ApiError.badRequest('totp_setup_missing', 'Start two-factor setup again.');
    }
    const secret = this.box.open(auth.session.pendingSecretSealed);
    await this.checkCode(auth, secret, code, ctx);

    const recoveryCodes = generateRecoveryCodes();
    await this.prisma.adminUser.update({
      where: { id: auth.admin.id },
      data: {
        totpSecretEnc: this.box.seal(secret),
        totpEnabledAt: new Date(),
        recoveryCodeHashes: recoveryCodes.map((c) => sha256Hex(normaliseRecoveryCode(c))),
      },
    });
    await this.audit(auth.admin.id, 'auth.totp_enrolled', ctx);
    const completed = await this.complete(auth, ctx);
    return { ...completed, recoveryCodes };
  }

  /** Step 2: TOTP code or a one-time recovery code. */
  async verifyTotp(
    auth: AdminAuth,
    input: { code: string } | { recoveryCode: string },
    ctx: ClientInfo,
  ) {
    if (!auth.admin.totpSecretEnc)
      throw ApiError.badRequest('totp_not_enrolled', 'Set up two-factor first.');

    if ('recoveryCode' in input) {
      const hash = sha256Hex(normaliseRecoveryCode(input.recoveryCode));
      if (!auth.admin.recoveryCodeHashes.includes(hash)) {
        await this.failedCode(auth, ctx);
        throw ApiError.badRequest(
          'invalid_code',
          'That recovery code is not valid or has been used.',
          {
            recoveryCode: 'That recovery code is not valid or has been used.',
          },
        );
      }
      await this.prisma.adminUser.update({
        where: { id: auth.admin.id },
        data: { recoveryCodeHashes: auth.admin.recoveryCodeHashes.filter((h) => h !== hash) },
      });
      await this.audit(auth.admin.id, 'auth.recovery_code_used', ctx, {
        remaining: auth.admin.recoveryCodeHashes.length - 1,
      });
    } else {
      await this.checkCode(auth, this.box.open(auth.admin.totpSecretEnc), input.code, ctx);
    }
    return this.complete(auth, ctx);
  }

  async logout(auth: AdminAuth): Promise<void> {
    await this.sessions.revoke(auth.session.sessionId);
  }

  // -------------------------------------------------------------------------

  private async checkCode(auth: AdminAuth, secret: string, code: string, ctx: ClientInfo) {
    await this.rateLimits.enforce(`rl:admin-totp:${auth.admin.id}`, 10, 15 * 60);
    const step = verifyTotp(secret, code, Date.now());
    // Each code is accepted once: block replays of the same 30-second step.
    const fresh =
      step !== null &&
      (await this.redis.client.set(`totp:used:${auth.admin.id}:${step}`, '1', 'EX', 120, 'NX')) ===
        'OK';
    if (!fresh) {
      await this.failedCode(auth, ctx);
      throw ApiError.badRequest(
        'invalid_code',
        'That code is not correct. Check the time on your phone and try again.',
        {
          code: 'That code is not correct.',
        },
      );
    }
  }

  private async failedCode(auth: AdminAuth, ctx: ClientInfo) {
    auth.session.totpFailures += 1;
    await this.recordLogin(auth.admin.id, auth.admin.email, 'TOTP_FAILED', ctx);
    if (auth.session.totpFailures >= TOTP_ATTEMPTS_PER_SESSION) {
      await this.sessions.revoke(auth.session.sessionId);
      throw new ApiError(
        HttpStatus.UNAUTHORIZED,
        'too_many_codes',
        'Too many incorrect codes. Please sign in again.',
      );
    }
    await this.sessions.save(auth.token, auth.session);
  }

  /** Replace the pending session with a fresh, fully signed-in one (prevents session fixation). */
  private async complete(auth: AdminAuth, ctx: ClientInfo) {
    await this.sessions.revoke(auth.session.sessionId);
    return this.signIn(auth.admin.id, auth.admin.email, ctx);
  }

  /** Issue a fully signed-in session and record the sign-in. */
  private async signIn(adminId: string, email: string, ctx: ClientInfo) {
    const { token, session } = await this.sessions.create({
      adminId,
      mfa: 'complete',
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    await this.prisma.adminUser.update({
      where: { id: adminId },
      data: { lastLoginAt: new Date() },
    });
    await this.recordLogin(adminId, email, 'SUCCESS', ctx);
    await this.audit(adminId, 'auth.login', ctx);
    return { token, session };
  }

  private recordLogin(
    adminUserId: string | null,
    identifier: string,
    outcome: 'SUCCESS' | 'BAD_CREDENTIALS' | 'BLOCKED' | 'RATE_LIMITED' | 'TOTP_FAILED',
    ctx: ClientInfo,
  ) {
    return this.prisma.loginEvent.create({
      data: {
        adminUserId,
        identifier,
        outcome,
        ipAddress: ctx.ip,
        userAgent: ctx.userAgent ?? null,
      },
    });
  }

  private audit(
    adminUserId: string,
    action: string,
    ctx: ClientInfo,
    after?: Record<string, unknown>,
  ) {
    return this.prisma.auditLog.create({
      data: {
        adminUserId,
        action,
        entityType: 'AdminUser',
        entityId: adminUserId,
        ipAddress: ctx.ip,
        userAgent: ctx.userAgent ?? null,
        ...(after ? { after: after as object } : {}),
      },
    });
  }
}

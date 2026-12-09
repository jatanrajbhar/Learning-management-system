import { randomInt } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Prisma, type AuthTokenType, type User } from '@codeforge/db';
import { AUTH, REFERRAL_CODE_ALPHABET, type ApiEnv, type RegisterData } from '@codeforge/validation';
import { ApiError } from '../common/api-error.js';
import { randomToken, sha256Hex } from '../common/crypto.js';
import { describeUserAgent, sleep, type ClientInfo } from '../common/http.js';
import { API_ENV } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { EmailService } from '../email/email.service.js';
import { PasswordService } from '../security/password.service.js';
import { RateLimitService } from '../security/rate-limit.service.js';
import { TurnstileService } from '../security/turnstile.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { StudentSessionService, type StudentSession } from './student-session.service.js';

export const VERIFY_TOKEN_HOURS = 48;
const LOGIN_FAILURE_LIMIT = 5;
const LOGIN_FAILURE_WINDOW = 15 * 60;
/** Forgot-password always takes at least this long, so timing does not reveal whether the account exists. */
const FORGOT_MIN_RESPONSE_MS = 400;

export interface RequestContext extends ClientInfo {
  /** Raw device id from the long-lived device cookie (hashed before storage). */
  deviceId: string | null;
}

export interface PublicUser {
  id: string;
  fullName: string;
  email: string;
  emailVerified: boolean;
  mobile: string;
  stateCode: string;
  profession: string;
  referralCode: string;
  nickname: string | null;
  /** True once the name is confirmed for a certificate and can no longer be edited. */
  nameLocked: boolean;
}

export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    emailVerified: Boolean(user.emailVerifiedAt),
    mobile: user.mobile,
    stateCode: user.stateCode,
    profession: user.profession,
    referralCode: user.referralCode,
    nickname: user.nickname,
    nameLocked: Boolean(user.nameLockedAt),
  };
}

const INVALID_CREDENTIALS = () =>
  new ApiError(
    HttpStatus.UNAUTHORIZED,
    'invalid_credentials',
    'The email or password is incorrect.',
  );

@Injectable()
export class AuthService {
  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: StudentSessionService,
    private readonly rateLimits: RateLimitService,
    private readonly turnstile: TurnstileService,
    private readonly settings: SettingsService,
    private readonly email: EmailService,
  ) {}

  // -------------------------------------------------------------------------
  // Registration (with referral capture and consent record)
  // -------------------------------------------------------------------------

  async register(data: RegisterData, ctx: RequestContext) {
    await this.rateLimits.enforce(`rl:register:ip:${ctx.ip}`, 10, 3600);
    await this.turnstile.assertHuman(data.turnstileToken, ctx.ip);

    const existing = await this.prisma.user.findUnique({
      where: { email: data.email },
      select: { id: true },
    });
    if (existing) throw this.emailTaken();

    const referrer = data.referralCode
      ? await this.prisma.user.findFirst({
          where: { referralCode: data.referralCode, status: 'ACTIVE' },
          select: { id: true, mobile: true },
        })
      : null;
    if (data.referralCode && !referrer) {
      throw ApiError.badRequest('invalid_referral', 'Please correct the highlighted fields.', {
        referralCode: 'This referral code is not valid. Check it or leave the field empty.',
      });
    }

    const deviceHash = ctx.deviceId ? sha256Hex(ctx.deviceId) : null;
    const [termsVersion, privacyVersion] = await Promise.all([
      this.latestLegalVersion('terms'),
      this.latestLegalVersion('privacy'),
    ]);
    const passwordHash = await this.passwords.hash(data.password);

    let user: User;
    try {
      user = await this.prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email: data.email,
            passwordHash,
            fullName: data.fullName,
            mobile: data.mobile,
            stateCode: data.stateCode,
            profession: data.profession,
            // Demo deployments send no email, so the confirmation link would never arrive and
            // checkout (which needs a confirmed address) would be out of reach.
            ...(this.env.DEMO_MODE ? { emailVerifiedAt: new Date() } : {}),
            referralCode: await this.uniqueReferralCode(tx),
            consents: {
              create: [
                {
                  purpose: 'TERMS',
                  granted: true,
                  documentVersionId: termsVersion,
                  ipAddress: ctx.ip,
                  userAgent: ctx.userAgent ?? null,
                },
                {
                  purpose: 'PRIVACY',
                  granted: true,
                  documentVersionId: privacyVersion,
                  ipAddress: ctx.ip,
                  userAgent: ctx.userAgent ?? null,
                },
                {
                  purpose: 'MARKETING_EMAIL',
                  granted: data.marketingOptIn,
                  ipAddress: ctx.ip,
                  userAgent: ctx.userAgent ?? null,
                },
              ],
            },
          },
        });

        if (referrer) {
          const flagReasons: string[] = [];
          if (referrer.mobile === data.mobile) flagReasons.push('same_mobile_as_referrer');
          if (deviceHash) {
            const sharedDevice = await tx.userSession.findFirst({
              where: { userId: referrer.id, deviceHash },
              select: { id: true },
            });
            if (sharedDevice) flagReasons.push('same_device_as_referrer');
          }
          await tx.referral.create({
            data: {
              referrerId: referrer.id,
              refereeId: created.id,
              codeUsed: data.referralCode!,
              flagged: flagReasons.length > 0,
              flagReasons,
            },
          });
        }
        return created;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw this.emailTaken();
      throw error;
    }

    if (!user.emailVerifiedAt) await this.sendVerificationEmail(user);
    const { token, session } = await this.sessions.create({
      userId: user.id,
      rememberMe: false,
      deviceHash,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    await this.prisma.loginEvent.create({
      data: {
        userId: user.id,
        identifier: user.email,
        outcome: 'SUCCESS',
        ipAddress: ctx.ip,
        userAgent: ctx.userAgent ?? null,
      },
    });
    return { user, token, session };
  }

  // -------------------------------------------------------------------------
  // Login / logout
  // -------------------------------------------------------------------------

  async login(
    input: { email: string; password: string; rememberMe: boolean },
    ctx: RequestContext,
  ) {
    await this.rateLimits.enforce(`rl:login:ip:${ctx.ip}`, 50, 15 * 60);
    const failuresKey = `rl:login:fail:${input.email}`;
    const lock = await this.rateLimits.peek(failuresKey, LOGIN_FAILURE_LIMIT);
    if (!lock.allowed) {
      await this.recordLogin(null, input.email, 'RATE_LIMITED', ctx);
      throw ApiError.tooManyRequests(
        lock.retryAfterSeconds,
        `Too many unsuccessful attempts. Try again in ${Math.ceil(lock.retryAfterSeconds / 60)} minutes, or reset your password.`,
      );
    }

    const user = await this.prisma.user.findUnique({ where: { email: input.email } });
    const passwordOk = await this.passwords.verify(user?.passwordHash, input.password);

    if (!user || !passwordOk || user.status === 'DELETED') {
      await this.rateLimits.hit(failuresKey, LOGIN_FAILURE_LIMIT, LOGIN_FAILURE_WINDOW);
      await this.recordLogin(user?.id ?? null, input.email, 'BAD_CREDENTIALS', ctx);
      throw INVALID_CREDENTIALS();
    }
    if (user.status === 'BLOCKED') {
      await this.recordLogin(user.id, input.email, 'BLOCKED', ctx);
      throw ApiError.forbidden(
        'account_blocked',
        'This account has been suspended. Please contact the academy for help.',
      );
    }

    await this.rateLimits.reset(failuresKey);
    if (this.passwords.needsRehash(user.passwordHash)) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { passwordHash: await this.passwords.hash(input.password) },
      });
    }

    const deviceHash = ctx.deviceId ? sha256Hex(ctx.deviceId) : null;
    const hadSessionsBefore =
      (await this.prisma.userSession.count({ where: { userId: user.id } })) > 0;
    const knownDevice = deviceHash ? await this.sessions.isKnownDevice(user.id, deviceHash) : false;
    const signedOutElsewhere = await this.sessions.makeRoom(
      user.id,
      await this.settings.maxActiveSessions(),
    );

    const { token, session } = await this.sessions.create({
      userId: user.id,
      rememberMe: input.rememberMe,
      deviceHash,
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await this.recordLogin(user.id, input.email, 'SUCCESS', ctx);

    // New-device email (and tell the student if an older session was signed out).
    if ((hadSessionsBefore && !knownDevice) || signedOutElsewhere > 0) {
      await this.email.send(user.email, 'new-sign-in', {
        fullName: user.fullName,
        device: describeUserAgent(ctx.userAgent),
        ip: ctx.ip,
        when: new Date(),
        signedOutElsewhere,
        securityUrl: `${this.env.LEARN_URL}/account/security`,
      });
    }
    return { user, token, session, signedOutElsewhere };
  }

  async logout(session: StudentSession): Promise<void> {
    await this.sessions.revoke(session.sessionId, 'logout');
  }

  // -------------------------------------------------------------------------
  // Email verification
  // -------------------------------------------------------------------------

  async sendVerificationEmail(user: User): Promise<void> {
    const token = await this.issueToken(
      user.id,
      'EMAIL_VERIFICATION',
      VERIFY_TOKEN_HOURS * 60,
      null,
    );
    await this.email.send(user.email, 'verify-email', {
      fullName: user.fullName,
      url: `${this.env.LEARN_URL}/verify-email?token=${token}`,
      hours: VERIFY_TOKEN_HOURS,
    });
  }

  async resendVerification(user: User): Promise<void> {
    if (user.emailVerifiedAt) return;
    await this.rateLimits.enforce(
      `rl:verify-resend:${user.id}`,
      3,
      3600,
      'We have already sent several emails. Please check your inbox and spam folder, or try again in an hour.',
    );
    await this.sendVerificationEmail(user);
  }

  async verifyEmail(token: string, ip: string): Promise<void> {
    await this.rateLimits.enforce(`rl:verify:ip:${ip}`, 30, 3600);
    const row = await this.findUsableToken(token, 'EMAIL_VERIFICATION');
    if (!row) {
      throw ApiError.badRequest(
        'invalid_token',
        'This confirmation link is invalid or has expired. Sign in and request a new one.',
      );
    }
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: row.userId },
        data: { emailVerifiedAt: new Date() },
      }),
      this.prisma.authToken.updateMany({
        where: { userId: row.userId, type: 'EMAIL_VERIFICATION', usedAt: null },
        data: { usedAt: new Date() },
      }),
    ]);
  }

  // -------------------------------------------------------------------------
  // Forgot / reset / change password
  // -------------------------------------------------------------------------

  /** Same response and similar timing whether or not the account exists (no enumeration). */
  async requestPasswordReset(
    email: string,
    turnstileToken: string | undefined,
    ctx: ClientInfo,
  ): Promise<void> {
    await this.rateLimits.enforce(`rl:forgot:ip:${ctx.ip}`, 10, 3600);
    await this.turnstile.assertHuman(turnstileToken, ctx.ip);
    await Promise.all([this.issueResetIfEligible(email, ctx.ip), sleep(FORGOT_MIN_RESPONSE_MS)]);
  }

  private async issueResetIfEligible(email: string, ip: string): Promise<void> {
    const perEmail = await this.rateLimits.hit(`rl:forgot:email:${email}`, 3, 3600);
    if (!perEmail.allowed) return;
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.status !== 'ACTIVE') return;
    // A new link replaces any earlier unused ones.
    await this.prisma.authToken.updateMany({
      where: { userId: user.id, type: 'PASSWORD_RESET', usedAt: null },
      data: { usedAt: new Date() },
    });
    const token = await this.issueToken(user.id, 'PASSWORD_RESET', AUTH.RESET_TOKEN_MINUTES, ip);
    await this.email.send(user.email, 'password-reset', {
      fullName: user.fullName,
      url: `${this.env.LEARN_URL}/reset-password?token=${token}`,
      minutes: AUTH.RESET_TOKEN_MINUTES,
    });
  }

  /** Checks a reset link before showing the form (does not consume it). */
  async checkResetToken(token: string, ip: string): Promise<boolean> {
    await this.rateLimits.enforce(`rl:reset-check:ip:${ip}`, 60, 3600);
    return Boolean(await this.findUsableToken(token, 'PASSWORD_RESET'));
  }

  async resetPassword(token: string, password: string, ip: string): Promise<void> {
    await this.rateLimits.enforce(`rl:reset:ip:${ip}`, 20, 3600);
    const row = await this.findUsableToken(token, 'PASSWORD_RESET');
    if (!row) {
      throw ApiError.badRequest(
        'invalid_token',
        'This reset link is invalid, has expired or has already been used. Request a new one.',
      );
    }
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: row.userId } });
    if (password.toLowerCase() === user.email) {
      throw ApiError.badRequest('validation_failed', 'Please correct the highlighted fields.', {
        password: 'Your password must not be your email address.',
      });
    }
    const passwordHash = await this.passwords.hash(password);
    await this.prisma.$transaction(async (tx) => {
      // Single use: claim the token atomically so two concurrent submissions cannot both succeed.
      const claimed = await tx.authToken.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (claimed.count !== 1) {
        throw ApiError.badRequest(
          'invalid_token',
          'This reset link has already been used. Request a new one.',
        );
      }
      await tx.user.update({ where: { id: user.id }, data: { passwordHash } });
    });
    await this.rateLimits.reset(`rl:login:fail:${user.email}`);
    await this.sessions.revokeAll(user.id, 'password_reset');
    await this.email.send(user.email, 'password-changed', {
      fullName: user.fullName,
      when: new Date(),
      supportEmail: 'support@webwrightacademy.com',
    });
  }

  async changePassword(
    user: User,
    session: StudentSession,
    currentPassword: string,
    newPassword: string,
  ) {
    await this.rateLimits.enforce(`rl:change-password:${user.id}`, 10, 3600);
    if (!(await this.passwords.verify(user.passwordHash, currentPassword))) {
      throw ApiError.badRequest('invalid_credentials', 'Please correct the highlighted fields.', {
        currentPassword: 'Your current password is incorrect.',
      });
    }
    if (newPassword.toLowerCase() === user.email) {
      throw ApiError.badRequest('validation_failed', 'Please correct the highlighted fields.', {
        newPassword: 'Your password must not be your email address.',
      });
    }
    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await this.passwords.hash(newPassword) },
    });
    const signedOut = await this.sessions.revokeAll(user.id, 'password_changed', session.sessionId);
    await this.email.send(user.email, 'password-changed', {
      fullName: user.fullName,
      when: new Date(),
      supportEmail: 'support@webwrightacademy.com',
    });
    return { signedOut };
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private emailTaken() {
    return ApiError.conflict('email_taken', 'An account with this email already exists.', {
      email: 'An account with this email already exists. Sign in or reset your password.',
    });
  }

  private async issueToken(
    userId: string,
    type: AuthTokenType,
    minutes: number,
    ip: string | null,
  ): Promise<string> {
    const token = randomToken();
    await this.prisma.authToken.create({
      data: {
        userId,
        type,
        tokenHash: sha256Hex(token),
        expiresAt: new Date(Date.now() + minutes * 60_000),
        requestedIp: ip,
      },
    });
    return token;
  }

  private findUsableToken(token: string, type: AuthTokenType) {
    return this.prisma.authToken.findFirst({
      where: { tokenHash: sha256Hex(token), type, usedAt: null, expiresAt: { gt: new Date() } },
    });
  }

  private async latestLegalVersion(slug: string): Promise<string | null> {
    const version = await this.prisma.legalDocumentVersion.findFirst({
      where: { document: { slug } },
      orderBy: { version: 'desc' },
      select: { id: true },
    });
    return version?.id ?? null;
  }

  private async uniqueReferralCode(tx: Prisma.TransactionClient): Promise<string> {
    for (let attempt = 0; attempt < 10; attempt++) {
      let code = '';
      for (let i = 0; i < 8; i++)
        code += REFERRAL_CODE_ALPHABET[randomInt(REFERRAL_CODE_ALPHABET.length)];
      const clash = await tx.user.findUnique({
        where: { referralCode: code },
        select: { id: true },
      });
      if (!clash) return code;
    }
    throw new Error('Could not generate a unique referral code.');
  }

  private recordLogin(
    userId: string | null,
    identifier: string,
    outcome: 'SUCCESS' | 'BAD_CREDENTIALS' | 'BLOCKED' | 'RATE_LIMITED',
    ctx: ClientInfo,
  ) {
    return this.prisma.loginEvent.create({
      data: { userId, identifier, outcome, ipAddress: ctx.ip, userAgent: ctx.userAgent ?? null },
    });
  }
}

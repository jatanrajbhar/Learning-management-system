import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  AUTH,
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  type RegisterData,
} from '@codeforge/validation';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { ApiError } from '../common/api-error.js';
import { randomToken } from '../common/crypto.js';
import { clearCookie, clientInfo, readCookie, setCookie } from '../common/http.js';
import { CurrentStudent, type StudentAuth } from '../common/request-context.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { AuthService, toPublicUser, type RequestContext } from './auth.service.js';
import { DEVICE_COOKIE_MAX_AGE, deviceCookieName, studentCookieName } from './cookies.js';
import { StudentAuthGuard } from './student-auth.guard.js';
import { StudentSessionService, type StudentSession } from './student-session.service.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: StudentSessionService,
  ) {}

  @Post('register')
  @HttpCode(201)
  async register(
    @Body(new ZodPipe(registerSchema)) body: RegisterData,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const ctx = this.context(req, res);
    const { user, token, session } = await this.auth.register(body, ctx);
    this.setSessionCookie(res, token, session);
    return { user: toPublicUser(user) };
  }

  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(loginSchema)) body: z.output<typeof loginSchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const ctx = this.context(req, res);
    const { user, token, session, signedOutElsewhere } = await this.auth.login(body, ctx);
    this.setSessionCookie(res, token, session);
    return { user: toPublicUser(user), signedOutElsewhere };
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const secure = this.sessions.cookieSecure;
    const session = await this.sessions.get(readCookie(req, studentCookieName(secure)));
    if (session) await this.auth.logout(session);
    clearCookie(res, studentCookieName(secure), secure);
  }

  @Get('me')
  @UseGuards(StudentAuthGuard)
  me(@CurrentStudent() { user, session }: StudentAuth) {
    return {
      user: toPublicUser(user),
      session: {
        rememberMe: session.rememberMe,
        expiresAt: new Date(session.expiresAt).toISOString(),
      },
    };
  }

  @Post('verify-email')
  @HttpCode(200)
  async verifyEmail(
    @Body(new ZodPipe(verifyEmailSchema)) body: { token: string },
    @Req() req: Request,
  ) {
    await this.auth.verifyEmail(body.token, clientInfo(req).ip);
    return { verified: true };
  }

  @Post('verify-email/resend')
  @HttpCode(202)
  @UseGuards(StudentAuthGuard)
  async resendVerification(@CurrentStudent() { user }: StudentAuth) {
    await this.auth.resendVerification(user);
    return { sent: !user.emailVerifiedAt };
  }

  @Post('forgot-password')
  @HttpCode(202)
  async forgotPassword(
    @Body(new ZodPipe(forgotPasswordSchema)) body: z.output<typeof forgotPasswordSchema>,
    @Req() req: Request,
  ) {
    await this.auth.requestPasswordReset(body.email, body.turnstileToken, clientInfo(req));
    return {
      message: `If an account exists for ${body.email}, we have sent a link to reset the password. The link expires in ${AUTH.RESET_TOKEN_MINUTES} minutes.`,
    };
  }

  @Post('reset-password/check')
  @HttpCode(200)
  async checkResetToken(
    @Body(new ZodPipe(verifyEmailSchema)) body: { token: string },
    @Req() req: Request,
  ) {
    return { valid: await this.auth.checkResetToken(body.token, clientInfo(req).ip) };
  }

  @Post('reset-password')
  @HttpCode(200)
  async resetPassword(
    @Body(new ZodPipe(resetPasswordSchema)) body: z.output<typeof resetPasswordSchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.resetPassword(body.token, body.password, clientInfo(req).ip);
    const secure = this.sessions.cookieSecure;
    clearCookie(res, studentCookieName(secure), secure);
    return { reset: true };
  }

  @Post('change-password')
  @HttpCode(200)
  @UseGuards(StudentAuthGuard)
  async changePassword(
    @Body(new ZodPipe(changePasswordSchema)) body: z.output<typeof changePasswordSchema>,
    @CurrentStudent() { user, session }: StudentAuth,
  ) {
    return this.auth.changePassword(user, session, body.currentPassword, body.newPassword);
  }

  // ----- Active sessions (SPEC §2.12 "active sessions with sign out everywhere") -----

  @Get('sessions')
  @UseGuards(StudentAuthGuard)
  async listSessions(@CurrentStudent() { user, session }: StudentAuth) {
    const rows = await this.sessions.listActive(user.id);
    return {
      sessions: rows.map((r) => ({
        id: r.id,
        device: r.deviceLabel,
        ipAddress: r.ipAddress,
        createdAt: r.createdAt.toISOString(),
        lastSeenAt: r.lastSeenAt.toISOString(),
        current: r.id === session.sessionId,
      })),
    };
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  @UseGuards(StudentAuthGuard)
  async revokeSession(
    @Param('id') id: string,
    @CurrentStudent() { user }: StudentAuth,
  ): Promise<void> {
    const active = await this.sessions.listActive(user.id);
    if (!active.some((r) => r.id === id))
      throw new ApiError(404, 'not_found', 'That session was not found.');
    await this.sessions.revoke(id, 'revoked_by_user');
  }

  @Post('sessions/sign-out-others')
  @HttpCode(200)
  @UseGuards(StudentAuthGuard)
  async signOutOthers(@CurrentStudent() { user, session }: StudentAuth) {
    return {
      signedOut: await this.sessions.revokeAll(user.id, 'signed_out_everywhere', session.sessionId),
    };
  }

  // -------------------------------------------------------------------------

  /** Client info plus the device cookie (issued here if the browser does not have one yet). */
  private context(req: Request, res: Response): RequestContext {
    const secure = this.sessions.cookieSecure;
    let deviceId = readCookie(req, deviceCookieName(secure)) ?? null;
    if (!deviceId || !/^[A-Za-z0-9_-]{43}$/.test(deviceId)) {
      deviceId = randomToken();
      setCookie(res, deviceCookieName(secure), deviceId, {
        secure,
        maxAgeSeconds: DEVICE_COOKIE_MAX_AGE,
      });
    }
    return { ...clientInfo(req), deviceId };
  }

  /** Remember me → persistent 30-day cookie; otherwise a browser-session cookie. */
  private setSessionCookie(res: Response, token: string, session: StudentSession): void {
    const secure = this.sessions.cookieSecure;
    setCookie(res, studentCookieName(secure), token, {
      secure,
      ...(session.rememberMe ? { maxAgeSeconds: AUTH.REMEMBER_ME_DAYS * 86400 } : {}),
    });
  }
}

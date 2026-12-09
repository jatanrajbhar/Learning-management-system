import { Body, Controller, Get, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { adminLoginSchema, adminTotpEnrolSchema, adminTotpVerifySchema } from '@codeforge/validation';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { adminCookieName } from '../auth/cookies.js';
import { clearCookie, clientInfo, readCookie, setCookie } from '../common/http.js';
import { CurrentAdmin, type AdminAuth } from '../common/request-context.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { AdminAuthGuard, AllowMfaStates } from './admin-auth.guard.js';
import { AdminAuthService } from './admin-auth.service.js';
import { AdminSessionService } from './admin-session.service.js';

@Controller('admin/auth')
export class AdminAuthController {
  constructor(
    private readonly auth: AdminAuthService,
    private readonly sessions: AdminSessionService,
  ) {}

  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(adminLoginSchema)) body: z.output<typeof adminLoginSchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { token, next } = await this.auth.login(body, clientInfo(req));
    this.setCookie(res, token);
    return { next };
  }

  @Get('totp/setup')
  @UseGuards(AdminAuthGuard)
  @AllowMfaStates('enrol')
  setup(@CurrentAdmin() auth: AdminAuth) {
    return this.auth.setupTotp(auth);
  }

  @Post('totp/enrol')
  @HttpCode(200)
  @UseGuards(AdminAuthGuard)
  @AllowMfaStates('enrol')
  async enrol(
    @Body(new ZodPipe(adminTotpEnrolSchema)) body: z.output<typeof adminTotpEnrolSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { token, recoveryCodes } = await this.auth.enrolTotp(auth, body.code, clientInfo(req));
    this.setCookie(res, token);
    return { recoveryCodes };
  }

  @Post('totp/verify')
  @HttpCode(200)
  @UseGuards(AdminAuthGuard)
  @AllowMfaStates('totp')
  async verify(
    @Body(new ZodPipe(adminTotpVerifySchema)) body: z.output<typeof adminTotpVerifySchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { token } = await this.auth.verifyTotp(auth, body, clientInfo(req));
    this.setCookie(res, token);
    return { signedIn: true };
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    const secure = this.sessions.cookieSecure;
    const session = await this.sessions.get(readCookie(req, adminCookieName(secure)));
    if (session) await this.sessions.revoke(session.sessionId);
    clearCookie(res, adminCookieName(secure), secure);
  }

  /** Also reports the pending state so the login screens know which step to show. */
  @Get('me')
  @UseGuards(AdminAuthGuard)
  @AllowMfaStates('totp', 'enrol', 'complete')
  me(@CurrentAdmin() { admin, session }: AdminAuth) {
    return {
      mfa: session.mfa,
      admin: {
        id: admin.id,
        fullName: admin.fullName,
        email: admin.email,
        role: admin.role.name,
        permissions: session.mfa === 'complete' ? admin.role.permissions : [],
        // Only meaningful for accounts that have set up two-factor.
        recoveryCodesRemaining:
          session.mfa === 'complete' && admin.totpEnabledAt
            ? admin.recoveryCodeHashes.length
            : undefined,
      },
    };
  }

  /** Admin sessions are browser-session cookies (no "remember me" for staff). */
  private setCookie(res: Response, token: string) {
    const secure = this.sessions.cookieSecure;
    setCookie(res, adminCookieName(secure), token, { secure });
  }
}

import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { Response } from 'express';
import { ApiError } from '../common/api-error.js';
import { clearCookie, readCookie } from '../common/http.js';
import type { AuthedRequest } from '../common/request-context.js';
import { PrismaService } from '../database/prisma.service.js';
import { studentCookieName } from './cookies.js';
import { StudentSessionService } from './student-session.service.js';

/** Requires a live student session; attaches the student and session to the request. */
@Injectable()
export class StudentAuthGuard implements CanActivate {
  constructor(
    private readonly sessions: StudentSessionService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const res = context.switchToHttp().getResponse<Response>();
    const secure = this.sessions.cookieSecure;
    const name = studentCookieName(secure);

    const session = await this.sessions.get(readCookie(req, name));
    if (!session) {
      if (readCookie(req, name)) clearCookie(res, name, secure);
      throw ApiError.unauthorized(
        'session_expired',
        'Your session has ended. Please sign in again.',
      );
    }
    const user = await this.prisma.user.findUnique({ where: { id: session.userId } });
    if (!user || user.status !== 'ACTIVE') {
      await this.sessions.revoke(session.sessionId, user ? 'account_blocked' : 'account_missing');
      clearCookie(res, name, secure);
      throw ApiError.unauthorized(
        'session_expired',
        'Your session has ended. Please sign in again.',
      );
    }
    req.student = { user, session };
    return true;
  }
}

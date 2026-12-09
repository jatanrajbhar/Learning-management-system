import { Injectable, SetMetadata, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import { ApiError } from '../common/api-error.js';
import { clearCookie, clientInfo, readCookie } from '../common/http.js';
import type { AuthedRequest } from '../common/request-context.js';
import { PrismaService } from '../database/prisma.service.js';
import { adminCookieName } from '../auth/cookies.js';
import { SettingsService } from '../settings/settings.service.js';
import { AdminSessionService, type MfaState } from './admin-session.service.js';
import { isIpAllowed } from './ip-allow-list.js';

const MFA_STATES = 'codeforge:admin-mfa-states';
const PERMISSIONS = 'codeforge:admin-permissions';

/** Endpoints reachable before two-factor is complete (TOTP setup and verification only). */
export const AllowMfaStates = (...states: MfaState[]) => SetMetadata(MFA_STATES, states);

/**
 * Role-based access: the admin's role must grant every listed permission ("*" grants all).
 * Example: @RequirePermissions('students.write')
 */
export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS, permissions);

export function roleGrants(
  rolePermissions: readonly string[],
  required: readonly string[],
): boolean {
  if (rolePermissions.includes('*')) return true;
  return required.every((permission) => {
    if (rolePermissions.includes(permission)) return true;
    const area = permission.split('.')[0];
    return rolePermissions.includes(`${area}.*`);
  });
}

/**
 * Admin access: live session, two-factor complete (unless the route allows a pending state),
 * active account, IP allow-list and role permissions — all enforced on the server.
 */
@Injectable()
export class AdminAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: AdminSessionService,
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const res = context.switchToHttp().getResponse<Response>();
    const secure = this.sessions.cookieSecure;
    const name = adminCookieName(secure);
    const token = readCookie(req, name);

    const allowList = await this.settings.adminIpAllowList();
    if (!isIpAllowed(clientInfo(req).ip, allowList)) {
      throw ApiError.forbidden(
        'ip_not_allowed',
        'Admin access is not permitted from this network.',
      );
    }

    const session = await this.sessions.get(token);
    if (!session || !token) {
      if (token) clearCookie(res, name, secure);
      throw ApiError.unauthorized(
        'session_expired',
        'Your session has ended. Please sign in again.',
      );
    }

    const allowedStates = this.reflector.getAllAndOverride<MfaState[] | undefined>(MFA_STATES, [
      context.getHandler(),
      context.getClass(),
    ]) ?? ['complete'];
    if (!allowedStates.includes(session.mfa)) {
      throw ApiError.unauthorized(
        session.mfa === 'enrol' ? 'totp_enrolment_required' : 'totp_required',
        'Complete two-factor authentication to continue.',
      );
    }

    const admin = await this.prisma.adminUser.findUnique({
      where: { id: session.adminId },
      include: { role: true },
    });
    if (!admin || admin.status !== 'ACTIVE') {
      await this.sessions.revoke(session.sessionId);
      clearCookie(res, name, secure);
      throw ApiError.unauthorized(
        'session_expired',
        'Your session has ended. Please sign in again.',
      );
    }

    const required = this.reflector.getAllAndOverride<string[] | undefined>(PERMISSIONS, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (required?.length && !roleGrants(admin.role.permissions, required)) {
      throw ApiError.forbidden('forbidden', 'Your role does not allow this action.');
    }

    req.admin = { admin, session, token };
    return true;
  }
}

import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AdminUser, Role, User } from '@codeforge/db';
import type { Request } from 'express';
import type { AdminSession } from '../admin-auth/admin-session.service.js';
import type { StudentSession } from '../auth/student-session.service.js';

export interface StudentAuth {
  user: User;
  session: StudentSession;
}

export interface AdminAuth {
  admin: AdminUser & { role: Role };
  session: AdminSession;
  token: string;
}

/** Attached to the request by StudentAuthGuard / AdminAuthGuard. */
export type AuthedRequest = Request & { student?: StudentAuth; admin?: AdminAuth };

export const CurrentStudent = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): StudentAuth => {
    const auth = ctx.switchToHttp().getRequest<AuthedRequest>().student;
    if (!auth) throw new Error('CurrentStudent used without StudentAuthGuard.');
    return auth;
  },
);

export const CurrentAdmin = createParamDecorator((_: unknown, ctx: ExecutionContext): AdminAuth => {
  const auth = ctx.switchToHttp().getRequest<AuthedRequest>().admin;
  if (!auth) throw new Error('CurrentAdmin used without AdminAuthGuard.');
  return auth;
});

import { randomInt } from 'node:crypto';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Prisma } from '@codeforge/db';
import {
  adminCreateSchema,
  adminUpdateSchema,
  auditQuerySchema,
  roleInputSchema,
} from '@codeforge/validation';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { AdminAuthGuard, RequirePermissions } from '../../admin-auth/admin-auth.guard.js';
import { AdminSessionService } from '../../admin-auth/admin-session.service.js';
import { ApiError } from '../../common/api-error.js';
import { istStamp, sendCsv } from '../../common/csv.js';
import { CurrentAdmin, type AdminAuth } from '../../common/request-context.js';
import { ZodPipe } from '../../common/zod.pipe.js';
import { PrismaService } from '../../database/prisma.service.js';
import { PasswordService } from '../../security/password.service.js';
import { AuditService } from '../audit.service.js';
import { uuidParam } from '../common/params.js';

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** A one-time password shown once to the Super Admin who creates or resets the account. */
export function temporaryPassword(): string {
  const groups = Array.from({ length: 4 }, () =>
    Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(''),
  );
  return groups.join('-');
}

const isSuper = (permissions: readonly string[]) => permissions.includes('*');

/** Staff accounts, roles and the audit log (SPEC §3 "Admin users & roles; audit log viewer"). */
@Controller('admin')
@UseGuards(AdminAuthGuard)
export class AdminUsersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly sessions: AdminSessionService,
    private readonly audit: AuditService,
  ) {}

  // =========================================================================
  // Staff accounts
  // =========================================================================

  @Get('users')
  @RequirePermissions('admins.manage')
  async list() {
    const admins = await this.prisma.adminUser.findMany({
      orderBy: [{ status: 'asc' }, { fullName: 'asc' }],
      include: { role: { select: { id: true, name: true } } },
    });
    return {
      admins: admins.map((a) => ({
        id: a.id,
        email: a.email,
        fullName: a.fullName,
        role: a.role,
        status: a.status,
        twoFactorEnabled: Boolean(a.totpEnabledAt),
        recoveryCodesRemaining: a.totpEnabledAt ? a.recoveryCodeHashes.length : null,
        lastLoginAt: a.lastLoginAt,
        createdAt: a.createdAt,
      })),
    };
  }

  @Post('users')
  @RequirePermissions('admins.manage')
  async create(
    @Body(new ZodPipe(adminCreateSchema)) body: z.output<typeof adminCreateSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    await this.findRole(body.roleId);
    const password = temporaryPassword();
    try {
      const admin = await this.prisma.adminUser.create({
        data: {
          email: body.email,
          fullName: body.fullName,
          roleId: body.roleId,
          passwordHash: await this.passwords.hash(password),
        },
        include: { role: { select: { id: true, name: true } } },
      });
      await this.audit.record(auth, req, {
        action: 'admin.create',
        entityType: 'AdminUser',
        entityId: admin.id,
        after: { email: admin.email, fullName: admin.fullName, role: admin.role.name },
      });
      return {
        admin: { id: admin.id, email: admin.email, fullName: admin.fullName, role: admin.role },
        temporaryPassword: password,
      };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw ApiError.conflict('email_taken', 'A staff account with this email already exists.', {
          email: 'A staff account with this email already exists.',
        });
      }
      throw error;
    }
  }

  @Patch('users/:id')
  @RequirePermissions('admins.manage')
  async update(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(adminUpdateSchema)) body: z.output<typeof adminUpdateSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const target = await this.findAdmin(id);
    const self = target.id === auth.admin.id;
    if (self && body.status === 'DISABLED')
      throw ApiError.badRequest('self_disable', 'You cannot disable your own account.');
    if (self && body.roleId && body.roleId !== target.roleId) {
      throw ApiError.badRequest('self_role', 'Ask another Super Admin to change your role.');
    }

    const newRole = body.roleId ? await this.findRole(body.roleId) : target.role;
    const losesSuper =
      isSuper(target.role.permissions) &&
      target.status === 'ACTIVE' &&
      (!isSuper(newRole.permissions) || body.status === 'DISABLED');
    if (losesSuper) await this.assertAnotherSuperAdmin(target.id);

    const after = await this.prisma.adminUser.update({
      where: { id },
      data: {
        ...(body.fullName ? { fullName: body.fullName } : {}),
        ...(body.roleId ? { roleId: body.roleId } : {}),
        ...(body.status ? { status: body.status } : {}),
      },
      include: { role: { select: { id: true, name: true } } },
    });
    // A disabled account, or one whose permissions changed, starts again with a fresh sign-in.
    if (body.status === 'DISABLED' || (body.roleId && body.roleId !== target.roleId)) {
      await this.sessions.revokeAll(id);
    }
    await this.audit.record(auth, req, {
      action: 'admin.update',
      entityType: 'AdminUser',
      entityId: id,
      before: { fullName: target.fullName, role: target.role.name, status: target.status },
      after: { fullName: after.fullName, role: after.role.name, status: after.status },
    });
    return after;
  }

  @Post('users/:id/reset-password')
  @HttpCode(200)
  @RequirePermissions('admins.manage')
  async resetPassword(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const target = await this.findAdmin(id);
    const password = temporaryPassword();
    await this.prisma.adminUser.update({
      where: { id },
      data: { passwordHash: await this.passwords.hash(password) },
    });
    await this.sessions.revokeAll(id);
    await this.audit.record(auth, req, {
      action: 'admin.reset_password',
      entityType: 'AdminUser',
      entityId: id,
      after: { email: target.email },
    });
    return { temporaryPassword: password };
  }

  /** For a lost phone: the account sets up two-factor again at its next sign-in. */
  @Post('users/:id/reset-two-factor')
  @HttpCode(200)
  @RequirePermissions('admins.manage')
  async resetTwoFactor(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const target = await this.findAdmin(id);
    if (target.id === auth.admin.id) {
      throw ApiError.badRequest(
        'self_two_factor',
        'Ask another Super Admin to reset your two-factor authentication.',
      );
    }
    await this.prisma.adminUser.update({
      where: { id },
      data: { totpSecretEnc: null, totpEnabledAt: null, recoveryCodeHashes: [] },
    });
    await this.sessions.revokeAll(id);
    await this.audit.record(auth, req, {
      action: 'admin.reset_two_factor',
      entityType: 'AdminUser',
      entityId: id,
      after: { email: target.email },
    });
    return { reset: true };
  }

  // =========================================================================
  // Roles
  // =========================================================================

  @Get('roles')
  @RequirePermissions('admins.manage')
  async roles() {
    const roles = await this.prisma.role.findMany({
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
      include: { _count: { select: { admins: true } } },
    });
    return { roles: roles.map(({ _count, ...r }) => ({ ...r, memberCount: _count.admins })) };
  }

  @Post('roles')
  @RequirePermissions('admins.manage')
  async createRole(
    @Body(new ZodPipe(roleInputSchema)) body: z.output<typeof roleInputSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const role = await this.prisma.role
      .create({
        data: {
          name: body.name,
          description: body.description ?? null,
          permissions: body.permissions,
        },
      })
      .catch(this.nameTaken);
    await this.audit.record(auth, req, {
      action: 'role.create',
      entityType: 'Role',
      entityId: role.id,
      after: role,
    });
    return role;
  }

  @Patch('roles/:id')
  @RequirePermissions('admins.manage')
  async updateRole(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(roleInputSchema)) body: z.output<typeof roleInputSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.findRole(id);
    if (isSuper(before.permissions)) {
      throw ApiError.badRequest(
        'super_admin_locked',
        'The Super Admin role always has every permission and cannot be edited.',
      );
    }
    if (before.isSystem && body.name !== before.name) {
      throw ApiError.badRequest('system_role', 'Built-in roles keep their names.', {
        name: 'Built-in roles keep their names.',
      });
    }
    if (before.id === auth.admin.roleId && !body.permissions.includes('admins.manage')) {
      throw ApiError.badRequest(
        'self_lockout',
        'Removing "manage staff" from your own role would lock you out of this page.',
      );
    }
    const after = await this.prisma.role
      .update({
        where: { id },
        data: {
          name: body.name,
          description: body.description ?? null,
          permissions: body.permissions,
        },
      })
      .catch(this.nameTaken);
    await this.audit.record(auth, req, {
      action: 'role.update',
      entityType: 'Role',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  @Delete('roles/:id')
  @HttpCode(204)
  @RequirePermissions('admins.manage')
  async deleteRole(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const role = await this.prisma.role.findUnique({
      where: { id },
      include: { _count: { select: { admins: true } } },
    });
    if (!role) throw new ApiError(404, 'not_found', 'That role was not found.');
    if (role.isSystem)
      throw ApiError.badRequest('system_role', 'Built-in roles cannot be deleted.');
    if (role._count.admins)
      throw ApiError.conflict('role_in_use', 'Move its staff to another role first.');
    await this.prisma.role.delete({ where: { id } });
    await this.audit.record(auth, req, {
      action: 'role.delete',
      entityType: 'Role',
      entityId: id,
      before: role,
    });
  }

  // =========================================================================
  // Audit log (newest first, cursor-paged)
  // =========================================================================

  /** The audit log with the same filters, oldest entries last (up to 50,000 rows). */
  @Get('audit/export')
  @RequirePermissions('audit.read')
  async auditExport(
    @Query(new ZodPipe(auditQuerySchema)) q: z.output<typeof auditQuerySchema>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        ...(q.adminUserId ? { adminUserId: q.adminUserId } : {}),
        ...(q.action ? { action: { startsWith: q.action } } : {}),
        ...(q.entityType ? { entityType: q.entityType } : {}),
        ...(q.before ? { createdAt: { lt: new Date(q.before) } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 50_000,
      include: { adminUser: { select: { fullName: true, email: true } } },
    });
    return sendCsv(
      res,
      'audit-log',
      [
        'When (IST)',
        'Staff',
        'Staff email',
        'Action',
        'Record type',
        'Record id',
        'Before',
        'After',
        'IP address',
      ],
      rows.map((r) => [
        istStamp(r.createdAt),
        r.adminUser?.fullName ?? '',
        r.adminUser?.email ?? '',
        r.action,
        r.entityType,
        r.entityId ?? '',
        r.before === null ? '' : JSON.stringify(r.before),
        r.after === null ? '' : JSON.stringify(r.after),
        r.ipAddress ?? '',
      ]),
    );
  }

  @Get('audit')
  @RequirePermissions('audit.read')
  async auditLog(@Query(new ZodPipe(auditQuerySchema)) q: z.output<typeof auditQuerySchema>) {
    const rows = await this.prisma.auditLog.findMany({
      where: {
        ...(q.adminUserId ? { adminUserId: q.adminUserId } : {}),
        ...(q.action ? { action: { startsWith: q.action } } : {}),
        ...(q.entityType ? { entityType: q.entityType } : {}),
        ...(q.before ? { createdAt: { lt: new Date(q.before) } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: q.limit + 1,
      include: { adminUser: { select: { fullName: true, email: true } } },
    });
    const page = rows.slice(0, q.limit);
    const [actions, entityTypes] = await Promise.all([
      this.prisma.auditLog.findMany({
        distinct: ['action'],
        select: { action: true },
        orderBy: { action: 'asc' },
      }),
      this.prisma.auditLog.findMany({
        distinct: ['entityType'],
        select: { entityType: true },
        orderBy: { entityType: 'asc' },
      }),
    ]);
    return {
      entries: page,
      nextBefore: rows.length > q.limit ? page[page.length - 1]!.createdAt.toISOString() : null,
      filters: {
        actions: actions.map((a) => a.action),
        entityTypes: entityTypes.map((e) => e.entityType),
      },
    };
  }

  // -------------------------------------------------------------------------

  private async findAdmin(id: string) {
    const admin = await this.prisma.adminUser.findUnique({
      where: { id },
      include: { role: true },
    });
    if (!admin) throw new ApiError(404, 'not_found', 'That staff account was not found.');
    return admin;
  }

  private async findRole(id: string) {
    const role = await this.prisma.role.findUnique({ where: { id } });
    if (!role)
      throw ApiError.badRequest('unknown_role', 'Choose a role.', { roleId: 'Choose a role.' });
    return role;
  }

  private async assertAnotherSuperAdmin(exceptId: string) {
    const others = await this.prisma.adminUser.count({
      where: { id: { not: exceptId }, status: 'ACTIVE', role: { permissions: { has: '*' } } },
    });
    if (!others) {
      throw ApiError.conflict(
        'last_super_admin',
        'There must always be at least one active Super Admin.',
      );
    }
  }

  private nameTaken = (error: unknown): never => {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw ApiError.conflict('name_taken', 'A role with that name already exists.', {
        name: 'A role with that name already exists.',
      });
    }
    throw error;
  };
}

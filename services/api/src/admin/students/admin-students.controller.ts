import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  extendAccessSchema,
  grantAccessSchema,
  reasonSchema,
  studentListQuerySchema,
  studentNameSchema,
  type StudentListQuery,
} from '@codeforge/validation';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { AdminAuthGuard, RequirePermissions } from '../../admin-auth/admin-auth.guard.js';
import { istStamp, toCsv } from '../../common/csv.js';
import { CurrentAdmin, type AdminAuth } from '../../common/request-context.js';
import { ZodPipe } from '../../common/zod.pipe.js';
import { AuditService } from '../audit.service.js';
import { uuidParam } from '../common/params.js';
import { AdminStudentsService } from './admin-students.service.js';

const csvHeaders = (res: Response, name: string) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${name}-${istStamp(new Date()).slice(0, 10)}.csv"`,
  );
  res.setHeader('Cache-Control', 'private, no-store');
};

/** ADMIN → Students: list, profile and actions (SPEC §3). */
@Controller('admin/students')
@UseGuards(AdminAuthGuard)
export class AdminStudentsController {
  constructor(
    private readonly students: AdminStudentsService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermissions('students.read')
  list(@Query(new ZodPipe(studentListQuerySchema)) q: StudentListQuery) {
    return this.students.list(q);
  }

  @Get('export')
  @RequirePermissions('students.read')
  @Header('Cache-Control', 'private, no-store')
  async export(
    @Query(new ZodPipe(studentListQuerySchema)) q: StudentListQuery,
    @Res({ passthrough: true }) res: Response,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const { students } = await this.students.list(q, { all: true });
    await this.audit.record(auth, req, {
      action: 'students.export',
      entityType: 'User',
      after: { ...q, rows: students.length },
    });
    csvHeaders(res, 'students');
    return toCsv(
      [
        'Name',
        'Email',
        'Mobile',
        'State',
        'Profession',
        'Status',
        'Test account',
        'Access',
        'Courses',
        'Access until (IST)',
        'Sub-chapters completed',
        'Registered (IST)',
        'Last sign-in (IST)',
      ],
      students.map((s) => [
        s.fullName,
        s.email,
        s.mobile,
        s.stateCode,
        s.profession,
        s.status,
        s.isTest ? 'Yes' : 'No',
        s.access,
        s.courses.join('; '),
        istStamp(s.accessUntil),
        s.completedSubChapters,
        istStamp(s.createdAt),
        istStamp(s.lastLoginAt),
      ]),
    );
  }

  @Get(':id')
  @RequirePermissions('students.read')
  profile(@Param('id', uuidParam) id: string) {
    return this.students.profile(id);
  }

  @Get(':id/progress')
  @RequirePermissions('students.read')
  progress(@Param('id', uuidParam) id: string) {
    return this.students.progress(id);
  }

  @Get(':id/quiz-attempts')
  @RequirePermissions('students.read')
  quizAttempts(@Param('id', uuidParam) id: string) {
    return this.students.quizAttempts(id);
  }

  @Get(':id/quiz-attempts.csv')
  @RequirePermissions('students.read')
  async quizAttemptsCsv(
    @Param('id', uuidParam) id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { attempts } = await this.students.quizAttempts(id);
    csvHeaders(res, 'quiz-answers');
    return toCsv(
      [
        'Course',
        'Sub-chapter',
        'Title',
        'Attempt',
        'First attempt',
        'Score',
        'Passed',
        'Completed (IST)',
        'Question',
        'Answer given',
        'Correct answer',
        'Right',
      ],
      attempts.flatMap((a) =>
        a.answers.map((x) => [
          a.course,
          a.label,
          a.title,
          a.attemptNumber,
          a.isFirstAttempt ? 'Yes' : 'No',
          `${a.correctCount}/3`,
          a.passed === null ? '' : a.passed ? 'Yes' : 'No',
          istStamp(a.completedAt),
          x.prompt,
          x.selected ?? '',
          x.correct ?? '',
          x.isCorrect === null ? '' : x.isCorrect ? 'Yes' : 'No',
        ]),
      ),
    );
  }

  @Get(':id/activity')
  @RequirePermissions('students.read')
  activity(@Param('id', uuidParam) id: string) {
    return this.students.activity(id);
  }

  // ---- Actions -----------------------------------------------------------------

  @Post(':id/entitlements')
  @RequirePermissions('students.write')
  @HttpCode(201)
  async grant(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(grantAccessSchema)) body: z.output<typeof grantAccessSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const e = await this.students.grant(auth.admin.id, id, body);
    await this.audit.record(auth, req, {
      action: 'student.access.grant',
      entityType: 'Entitlement',
      entityId: e.id,
      after: { userId: id, ...body },
    });
    return e;
  }

  @Patch(':id/entitlements/:entitlementId')
  @RequirePermissions('students.write')
  async extend(
    @Param('id', uuidParam) id: string,
    @Param('entitlementId', uuidParam) entitlementId: string,
    @Body(new ZodPipe(extendAccessSchema)) body: z.output<typeof extendAccessSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const { before, after } = await this.students.extend(id, entitlementId, body.validUntil);
    await this.audit.record(auth, req, {
      action: 'student.access.change',
      entityType: 'Entitlement',
      entityId: entitlementId,
      before: { validUntil: before.validUntil },
      after: { validUntil: after.validUntil },
    });
    return after;
  }

  @Post(':id/entitlements/:entitlementId/revoke')
  @RequirePermissions('students.write')
  @HttpCode(200)
  async revoke(
    @Param('id', uuidParam) id: string,
    @Param('entitlementId', uuidParam) entitlementId: string,
    @Body(new ZodPipe(reasonSchema)) body: z.output<typeof reasonSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const e = await this.students.revokeAccess(id, entitlementId, body.reason);
    await this.audit.record(auth, req, {
      action: 'student.access.revoke',
      entityType: 'Entitlement',
      entityId: entitlementId,
      after: body,
    });
    return e;
  }

  @Post(':id/sign-out')
  @RequirePermissions('students.write')
  @HttpCode(200)
  async signOut(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const signedOut = await this.students.signOutAll(id);
    await this.audit.record(auth, req, {
      action: 'student.sign_out_all',
      entityType: 'User',
      entityId: id,
      after: { signedOut },
    });
    return { signedOut };
  }

  @Post(':id/block')
  @RequirePermissions('students.write')
  @HttpCode(200)
  async block(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(reasonSchema)) body: z.output<typeof reasonSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const result = await this.students.block(id, body.reason);
    await this.audit.record(auth, req, {
      action: 'student.block',
      entityType: 'User',
      entityId: id,
      after: { ...body, ...result },
    });
    return result;
  }

  @Post(':id/unblock')
  @RequirePermissions('students.write')
  @HttpCode(200)
  async unblock(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    await this.students.unblock(id);
    await this.audit.record(auth, req, {
      action: 'student.unblock',
      entityType: 'User',
      entityId: id,
    });
    return { ok: true };
  }

  @Post(':id/progress/:subChapterId/reset')
  @RequirePermissions('students.write')
  @HttpCode(200)
  async resetProgress(
    @Param('id', uuidParam) id: string,
    @Param('subChapterId', uuidParam) subChapterId: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.students.resetProgress(id, subChapterId);
    await this.audit.record(auth, req, {
      action: 'student.progress.reset',
      entityType: 'LessonProgress',
      entityId: before.id,
      before: {
        userId: id,
        subChapterId,
        watchedSeconds: before.watchedSeconds,
        videoCompletedAt: before.videoCompletedAt,
        quizPassedAt: before.quizPassedAt,
        completedAt: before.completedAt,
      },
    });
    return { ok: true };
  }

  @Patch(':id/name')
  @RequirePermissions('students.write')
  async rename(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(studentNameSchema)) body: z.output<typeof studentNameSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const result = await this.students.rename(id, body.fullName);
    await this.audit.record(auth, req, {
      action: 'student.name.correct',
      entityType: 'User',
      entityId: id,
      before: { fullName: result.before },
      after: { fullName: result.after },
    });
    return result;
  }
}

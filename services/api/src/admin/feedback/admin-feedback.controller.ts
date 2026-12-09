import { Body, Controller, Get, Param, Patch, Query, Req, UseGuards } from '@nestjs/common';
import { FEEDBACK_CATEGORIES, feedbackReviewSchema } from '@codeforge/validation';
import type { Request } from 'express';
import { z } from 'zod';
import { AdminAuthGuard, RequirePermissions } from '../../admin-auth/admin-auth.guard.js';
import { ApiError } from '../../common/api-error.js';
import { CurrentAdmin, type AdminAuth } from '../../common/request-context.js';
import { ZodPipe } from '../../common/zod.pipe.js';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit.service.js';
import { uuidParam } from '../common/params.js';

const listQuerySchema = z.object({
  status: z.enum(['NEW', 'REVIEWED', 'ALL']).default('ALL'),
  category: z.enum([...FEEDBACK_CATEGORIES, 'ALL']).default('ALL'),
  courseId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
const PAGE_SIZE = 30;

/** The ADMIN feedback inbox: what students think of the courses, teaching and the platform. */
@Controller('admin/feedback')
@UseGuards(AdminAuthGuard)
export class AdminFeedbackController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @RequirePermissions('feedback.read')
  async list(@Query(new ZodPipe(listQuerySchema)) query: z.output<typeof listQuerySchema>) {
    const where = {
      ...(query.status === 'ALL' ? {} : { status: query.status }),
      ...(query.category === 'ALL' ? {} : { category: query.category }),
      ...(query.courseId ? { courseId: query.courseId } : {}),
    };
    const [rows, total, counts, average] = await Promise.all([
      this.prisma.feedback.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        include: {
          user: { select: { fullName: true, email: true } },
          course: { select: { title: true, slug: true } },
          reviewedByAdmin: { select: { fullName: true } },
        },
      }),
      this.prisma.feedback.count({ where }),
      this.prisma.feedback.groupBy({ by: ['status'], _count: true, where: {} }),
      this.prisma.feedback.aggregate({ where, _avg: { rating: true } }),
    ]);
    return {
      feedback: rows.map((f) => ({
        id: f.id,
        category: f.category,
        rating: f.rating,
        message: f.message,
        status: f.status,
        adminNote: f.adminNote,
        student: f.user,
        course: f.course,
        reviewedBy: f.reviewedByAdmin?.fullName ?? null,
        reviewedAt: f.reviewedAt,
        createdAt: f.createdAt,
      })),
      page: query.page,
      pageSize: PAGE_SIZE,
      total,
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
      averageRating: average._avg.rating,
    };
  }

  @Patch(':id')
  @RequirePermissions('feedback.write')
  async review(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(feedbackReviewSchema)) body: z.output<typeof feedbackReviewSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.prisma.feedback.findUnique({ where: { id } });
    if (!before) throw new ApiError(404, 'not_found', 'That feedback was not found.');
    const after = await this.prisma.feedback.update({
      where: { id },
      data: {
        status: body.status,
        adminNote: body.adminNote ?? before.adminNote,
        reviewedByAdminId: body.status === 'REVIEWED' ? auth.admin.id : before.reviewedByAdminId,
        reviewedAt: body.status === 'REVIEWED' ? new Date() : before.reviewedAt,
      },
    });
    await this.audit.record(auth, req, {
      action: 'feedback.review',
      entityType: 'Feedback',
      entityId: id,
      before,
      after,
    });
    return after;
  }
}

import {
  Body,
  Controller,
  Get,
  Inject,
  Logger,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { doubtReplySchema, doubtStatusSchema, type ApiEnv } from '@codeforge/validation';
import type { Request } from 'express';
import { z } from 'zod';
import { AdminAuthGuard, RequirePermissions } from '../admin-auth/admin-auth.guard.js';
import { AuditService } from '../admin/audit.service.js';
import { uuidParam } from '../admin/common/params.js';
import { ApiError } from '../common/api-error.js';
import { Clock } from '../common/clock.js';
import { CurrentAdmin, type AdminAuth } from '../common/request-context.js';
import { API_ENV } from '../config/env.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { PrismaService } from '../database/prisma.service.js';
import { EmailService } from '../email/email.service.js';

const listQuerySchema = z.object({
  status: z.enum(['OPEN', 'ANSWERED', 'RESOLVED', 'ALL']).default('OPEN'),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
const PAGE_SIZE = 30;

/** ADMIN "Student questions": the inbox where faculty and support answer students. */
@Controller('admin/doubts')
@UseGuards(AdminAuthGuard)
export class AdminDoubtsController {
  private readonly logger = new Logger(AdminDoubtsController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
    private readonly email: EmailService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  @Get()
  @RequirePermissions('doubts.read')
  async list(@Query(new ZodPipe(listQuerySchema)) query: z.output<typeof listQuerySchema>) {
    const where = {
      ...(query.status === 'ALL' ? {} : { status: query.status }),
      ...(query.q
        ? {
            OR: [
              { subject: { contains: query.q, mode: 'insensitive' as const } },
              { body: { contains: query.q, mode: 'insensitive' as const } },
              { user: { fullName: { contains: query.q, mode: 'insensitive' as const } } },
              { user: { email: { contains: query.q, mode: 'insensitive' as const } } },
            ],
          }
        : {}),
    };
    const [rows, total, counts] = await Promise.all([
      // Oldest waiting first, so nobody is left at the bottom of the queue.
      this.prisma.doubt.findMany({
        where,
        orderBy: { updatedAt: query.status === 'OPEN' ? 'asc' : 'desc' },
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        include: {
          user: { select: { fullName: true, email: true } },
          course: { select: { title: true } },
          subChapter: { select: { title: true, position: true, chapter: { select: { position: true } } } },
          _count: { select: { replies: true } },
        },
      }),
      this.prisma.doubt.count({ where }),
      this.prisma.doubt.groupBy({ by: ['status'], _count: true }),
    ]);
    return {
      doubts: rows.map((d) => ({
        id: d.id,
        subject: d.subject,
        status: d.status,
        student: d.user,
        course: d.course?.title ?? null,
        lecture: d.subChapter
          ? `${d.subChapter.chapter.position}.${d.subChapter.position} ${d.subChapter.title}`
          : null,
        replyCount: d._count.replies,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
      })),
      page: query.page,
      pageSize: PAGE_SIZE,
      total,
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
    };
  }

  @Get(':id')
  @RequirePermissions('doubts.read')
  async one(@Param('id', uuidParam) id: string) {
    const d = await this.prisma.doubt.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        course: { select: { title: true } },
        subChapter: { select: { title: true, position: true, chapter: { select: { position: true } } } },
        replies: { orderBy: { createdAt: 'asc' }, include: { admin: { select: { fullName: true } } } },
      },
    });
    if (!d) throw new ApiError(404, 'not_found', 'That question was not found.');
    return {
      id: d.id,
      subject: d.subject,
      body: d.body,
      status: d.status,
      student: d.user,
      course: d.course?.title ?? null,
      lecture: d.subChapter
        ? `${d.subChapter.chapter.position}.${d.subChapter.position} ${d.subChapter.title}`
        : null,
      createdAt: d.createdAt,
      replies: d.replies.map((r) => ({
        id: r.id,
        body: r.body,
        createdAt: r.createdAt,
        from: r.admin ? 'staff' : 'student',
        staffName: r.admin?.fullName ?? null,
      })),
    };
  }

  @Post(':id/replies')
  @RequirePermissions('doubts.write')
  async reply(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(doubtReplySchema)) body: z.output<typeof doubtReplySchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const doubt = await this.prisma.doubt.findUnique({
      where: { id },
      select: {
        status: true,
        subject: true,
        user: { select: { email: true, fullName: true, status: true } },
      },
    });
    if (!doubt) throw new ApiError(404, 'not_found', 'That question was not found.');
    const [reply] = await this.prisma.$transaction([
      this.prisma.doubtReply.create({ data: { doubtId: id, adminId: auth.admin.id, body: body.body } }),
      this.prisma.doubt.update({ where: { id }, data: { status: 'ANSWERED', updatedAt: new Date(this.clock.now()) } }),
    ]);
    await this.audit.record(auth, req, { action: 'doubt.reply', entityType: 'Doubt', entityId: id, after: { replyId: reply.id } });

    // One email per round of answers: further staff replies before the student responds stay quiet.
    if (doubt.status !== 'ANSWERED' && doubt.user.status === 'ACTIVE') {
      try {
        await this.email.send(doubt.user.email, 'doubt-answered', {
          fullName: doubt.user.fullName,
          subject: doubt.subject,
          url: `${this.env.LEARN_URL}/doubts/${id}`,
        });
      } catch (error) {
        // The reply is saved and shows in the portal; a failed notification must not undo that.
        this.logger.warn(`Reply notification for question ${id} failed: ${(error as Error).message}`);
      }
    }
    return { id: reply.id };
  }

  /** Close a question without replying (a duplicate, say), or reopen it. */
  @Patch(':id')
  @RequirePermissions('doubts.write')
  async setStatus(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(doubtStatusSchema)) body: z.output<typeof doubtStatusSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.prisma.doubt.findUnique({ where: { id }, select: { id: true, status: true } });
    if (!before) throw new ApiError(404, 'not_found', 'That question was not found.');
    const after = await this.prisma.doubt.update({
      where: { id },
      data: { status: body.status, updatedAt: new Date(this.clock.now()) },
      select: { id: true, status: true },
    });
    await this.audit.record(auth, req, { action: 'doubt.status', entityType: 'Doubt', entityId: id, before, after });
    return after;
  }
}

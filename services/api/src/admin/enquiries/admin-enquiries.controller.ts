import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Prisma } from '@codeforge/db';
import { enquiryNoteSchema, enquiryReplySchema, enquiryUpdateSchema } from '@codeforge/validation';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AdminAuthGuard, RequirePermissions } from '../../admin-auth/admin-auth.guard.js';
import { ApiError } from '../../common/api-error.js';
import { istStamp, sendCsv } from '../../common/csv.js';
import { CurrentAdmin, type AdminAuth } from '../../common/request-context.js';
import { ZodPipe } from '../../common/zod.pipe.js';
import { PrismaService } from '../../database/prisma.service.js';
import { EmailService } from '../../email/email.service.js';
import { enquiryReference } from '../../public/enquiry.service.js';
import { AuditService } from '../audit.service.js';
import { uuidParam } from '../common/params.js';

const listQuerySchema = z.object({
  status: z.enum(['NEW', 'REPLIED', 'CLOSED', 'ALL']).default('ALL'),
  q: z.string().trim().max(120).optional(),
  assigned: z.enum(['me', 'unassigned', 'any']).default('any'),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
const PAGE_SIZE = 30;

/** Enquiries from the public site's "Ask a question" form (SPEC §3 Enquiries inbox). */
@Controller('admin')
@UseGuards(AdminAuthGuard)
export class AdminEnquiriesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly audit: AuditService,
  ) {}

  @Get('enquiries')
  @RequirePermissions('enquiries.read')
  async list(
    @Query(new ZodPipe(listQuerySchema)) query: z.output<typeof listQuerySchema>,
    @CurrentAdmin() auth: AdminAuth,
  ) {
    const where = this.listWhere(query, auth.admin.id);
    const [rows, total, counts] = await Promise.all([
      this.prisma.enquiry.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        include: {
          assignedTo: { select: { id: true, fullName: true } },
          _count: { select: { replies: true, notes: true } },
        },
      }),
      this.prisma.enquiry.count({ where }),
      this.prisma.enquiry.groupBy({ by: ['status'], _count: true }),
    ]);
    return {
      enquiries: rows.map((e) => ({
        id: e.id,
        reference: enquiryReference(e.id),
        name: e.name,
        email: e.email,
        subject: e.subject,
        status: e.status,
        createdAt: e.createdAt,
        assignedTo: e.assignedTo,
        replyCount: e._count.replies,
        noteCount: e._count.notes,
      })),
      page: query.page,
      pageSize: PAGE_SIZE,
      total,
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
    };
  }

  @Get('enquiries/export')
  @RequirePermissions('enquiries.read')
  async export(
    @Query(new ZodPipe(listQuerySchema)) query: z.output<typeof listQuerySchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Res({ passthrough: true }) res: Response,
  ) {
    const rows = await this.prisma.enquiry.findMany({
      where: this.listWhere(query, auth.admin.id),
      orderBy: { createdAt: 'desc' },
      take: 50_000,
      include: {
        assignedTo: { select: { fullName: true } },
        _count: { select: { replies: true } },
      },
    });
    return sendCsv(
      res,
      'enquiries',
      [
        'Reference',
        'Received (IST)',
        'Name',
        'Email',
        'Phone',
        'Subject',
        'Message',
        'Status',
        'Assigned to',
        'Replies',
      ],
      rows.map((e) => [
        enquiryReference(e.id),
        istStamp(e.createdAt),
        e.name,
        e.email,
        e.phone ?? '',
        e.subject,
        e.message,
        e.status,
        e.assignedTo?.fullName ?? '',
        e._count.replies,
      ]),
    );
  }

  @Get('enquiries/:id')
  @RequirePermissions('enquiries.read')
  async get(@Param('id', uuidParam) id: string) {
    const enquiry = await this.prisma.enquiry.findUnique({
      where: { id },
      include: {
        assignedTo: { select: { id: true, fullName: true } },
        notes: {
          orderBy: { createdAt: 'asc' },
          include: { adminUser: { select: { fullName: true } } },
        },
        replies: {
          orderBy: { createdAt: 'asc' },
          include: {
            adminUser: { select: { fullName: true } },
            emailLog: { select: { status: true, error: true } },
          },
        },
      },
    });
    if (!enquiry) throw new ApiError(404, 'not_found', 'That enquiry was not found.');
    return { ...enquiry, reference: enquiryReference(enquiry.id) };
  }

  /** Change status or assignee. */
  @Patch('enquiries/:id')
  @RequirePermissions('enquiries.write')
  async update(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(enquiryUpdateSchema)) body: z.output<typeof enquiryUpdateSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const before = await this.prisma.enquiry.findUnique({ where: { id } });
    if (!before) throw new ApiError(404, 'not_found', 'That enquiry was not found.');
    if (body.assignedToAdminId) {
      const assignee = await this.prisma.adminUser.findUnique({
        where: { id: body.assignedToAdminId },
      });
      if (!assignee || assignee.status !== 'ACTIVE') {
        throw ApiError.badRequest('unknown_assignee', 'Choose an active staff member.');
      }
    }
    const after = await this.prisma.enquiry.update({
      where: { id },
      data: {
        ...(body.status ? { status: body.status } : {}),
        ...(body.assignedToAdminId !== undefined
          ? { assignedToAdminId: body.assignedToAdminId }
          : {}),
      },
    });
    await this.audit.record(auth, req, {
      action: 'enquiry.update',
      entityType: 'Enquiry',
      entityId: id,
      before: { status: before.status, assignedToAdminId: before.assignedToAdminId },
      after: { status: after.status, assignedToAdminId: after.assignedToAdminId },
    });
    return after;
  }

  @Post('enquiries/:id/notes')
  @RequirePermissions('enquiries.write')
  async addNote(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(enquiryNoteSchema)) body: z.output<typeof enquiryNoteSchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    if (!(await this.prisma.enquiry.count({ where: { id } })))
      throw new ApiError(404, 'not_found', 'That enquiry was not found.');
    const note = await this.prisma.enquiryNote.create({
      data: { enquiryId: id, adminUserId: auth.admin.id, body: body.body },
    });
    await this.audit.record(auth, req, {
      action: 'enquiry.note',
      entityType: 'Enquiry',
      entityId: id,
      after: { noteId: note.id },
    });
    return note;
  }

  /** Reply by email from the panel; the enquiry is marked replied (or closed). */
  @Post('enquiries/:id/replies')
  @RequirePermissions('enquiries.write')
  async reply(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(enquiryReplySchema)) body: z.output<typeof enquiryReplySchema>,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const enquiry = await this.prisma.enquiry.findUnique({ where: { id } });
    if (!enquiry) throw new ApiError(404, 'not_found', 'That enquiry was not found.');

    const emailLogId = await this.email.send(enquiry.email, 'enquiry-reply', {
      name: enquiry.name,
      subject: body.subject,
      body: body.body,
      reference: enquiryReference(enquiry.id),
      staffName: auth.admin.fullName,
    });
    const reply = await this.prisma.$transaction(async (tx) => {
      const created = await tx.enquiryReply.create({
        data: {
          enquiryId: id,
          adminUserId: auth.admin.id,
          subject: body.subject,
          body: body.body,
          emailLogId,
        },
      });
      await tx.enquiry.update({
        where: { id },
        data: {
          status: body.close ? 'CLOSED' : 'REPLIED',
          assignedToAdminId: enquiry.assignedToAdminId ?? auth.admin.id,
        },
      });
      return created;
    });
    await this.audit.record(auth, req, {
      action: 'enquiry.reply',
      entityType: 'Enquiry',
      entityId: id,
      after: { replyId: reply.id, subject: body.subject, closed: body.close },
    });
    return reply;
  }

  /** Active staff, for the "Assign to" list. */
  @Get('staff-directory')
  @RequirePermissions('enquiries.read')
  async staff() {
    const staff = await this.prisma.adminUser.findMany({
      where: { status: 'ACTIVE' },
      orderBy: { fullName: 'asc' },
      select: { id: true, fullName: true },
    });
    return { staff };
  }

  private listWhere(
    query: z.output<typeof listQuerySchema>,
    adminId: string,
  ): Prisma.EnquiryWhereInput {
    return {
      ...(query.status !== 'ALL' ? { status: query.status } : {}),
      ...(query.assigned === 'me' ? { assignedToAdminId: adminId } : {}),
      ...(query.assigned === 'unassigned' ? { assignedToAdminId: null } : {}),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q, mode: 'insensitive' } },
              { email: { contains: query.q, mode: 'insensitive' } },
              { subject: { contains: query.q, mode: 'insensitive' } },
              { message: { contains: query.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
  }
}

import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { doubtCreateSchema, doubtReplySchema } from '@codeforge/validation';
import type { z } from 'zod';
import { uuidParam } from '../admin/common/params.js';
import { StudentAuthGuard } from '../auth/student-auth.guard.js';
import { ApiError } from '../common/api-error.js';
import { Clock } from '../common/clock.js';
import { CurrentStudent, type StudentAuth } from '../common/request-context.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { activeWhere } from '../commerce/entitlement.service.js';
import { PrismaService } from '../database/prisma.service.js';

/** At most this many new questions per student per hour. */
const HOURLY_LIMIT = 5;
/** Keep a runaway thread from growing without end. */
const MAX_REPLIES = 100;

type DoubtWithThread = {
  id: string;
  subject: string;
  body: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
  course: { title: string; slug: string } | null;
  subChapter: {
    id: string;
    title: string;
    position: number;
    chapter: { position: number; course: { slug: string } };
  } | null;
  replies: { id: string; body: string; createdAt: Date; admin: { fullName: string } | null }[];
};

const threadInclude = {
  course: { select: { title: true, slug: true } },
  subChapter: {
    select: {
      id: true,
      title: true,
      position: true,
      chapter: { select: { position: true, course: { select: { slug: true } } } },
    },
  },
  replies: {
    orderBy: { createdAt: 'asc' as const },
    include: { admin: { select: { fullName: true } } },
  },
} as const;

function shape(d: DoubtWithThread) {
  return {
    id: d.id,
    subject: d.subject,
    body: d.body,
    status: d.status,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    course: d.course,
    lecture: d.subChapter
      ? {
          id: d.subChapter.id,
          label: `${d.subChapter.chapter.position}.${d.subChapter.position}`,
          title: d.subChapter.title,
          courseSlug: d.subChapter.chapter.course.slug,
        }
      : null,
    replies: d.replies.map((r) => ({
      id: r.id,
      body: r.body,
      createdAt: r.createdAt,
      // Staff replies carry the faculty member's name; the student's own are "you".
      from: r.admin ? ('staff' as const) : ('student' as const),
      staffName: r.admin?.fullName ?? null,
    })),
  };
}

/** LEARN "Ask faculty": a student's questions and the replies to them. */
@Controller('learn/doubts')
@UseGuards(StudentAuthGuard)
export class StudentDoubtsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  @Get()
  async list(@CurrentStudent() auth: StudentAuth) {
    const rows = await this.prisma.doubt.findMany({
      where: { userId: auth.user.id },
      orderBy: { updatedAt: 'desc' },
      take: 100,
      include: { ...threadInclude, replies: { ...threadInclude.replies, take: 1, orderBy: { createdAt: 'desc' } } },
    });
    const counts = await this.prisma.doubt.groupBy({
      by: ['status'],
      where: { userId: auth.user.id },
      _count: true,
    });
    return {
      doubts: rows.map((d) => {
        const view = shape(d);
        const last = view.replies[0];
        return { ...view, body: undefined, replies: undefined, lastReplyFrom: last?.from ?? null, preview: d.body.slice(0, 200) };
      }),
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
    };
  }

  /** A student may ask once they have bought a course; about a lecture only while access is current. */
  @Post()
  async create(
    @Body(new ZodPipe(doubtCreateSchema)) body: z.output<typeof doubtCreateSchema>,
    @CurrentStudent() auth: StudentAuth,
  ) {
    const now = new Date(this.clock.now());
    const enrolled = await this.prisma.entitlement.findFirst({
      where: { userId: auth.user.id },
      select: { id: true },
    });
    if (!enrolled) {
      throw new ApiError(403, 'not_enrolled', 'Questions to the faculty are open to students who have subscribed to a course.');
    }

    let courseId: string | null = null;
    if (body.subChapterId) {
      const sub = await this.prisma.subChapter.findFirst({
        where: { id: body.subChapterId, status: 'PUBLISHED', chapter: { status: 'PUBLISHED', course: { status: 'PUBLISHED' } } },
        select: { chapter: { select: { courseId: true } } },
      });
      if (!sub) throw ApiError.badRequest('invalid_lecture', 'That lecture was not found.', { subChapterId: 'Choose a lecture from your course.' });
      const active = await this.prisma.entitlement.findFirst({
        where: { userId: auth.user.id, courseId: sub.chapter.courseId, ...activeWhere(now) },
        select: { id: true },
      });
      if (!active) throw new ApiError(403, 'locked', 'You can ask about a lecture while your access to its course is current.');
      courseId = sub.chapter.courseId;
    }

    const recent = await this.prisma.doubt.count({
      where: { userId: auth.user.id, createdAt: { gt: new Date(now.getTime() - 3600_000) } },
    });
    if (recent >= HOURLY_LIMIT) {
      throw new ApiError(429, 'rate_limited', 'You have asked several questions in the last hour. Please wait a little before asking another.');
    }

    const doubt = await this.prisma.doubt.create({
      data: {
        userId: auth.user.id,
        courseId,
        subChapterId: body.subChapterId ?? null,
        subject: body.subject,
        body: body.body,
        updatedAt: now,
      },
    });
    return { id: doubt.id };
  }

  @Get(':id')
  async one(@Param('id', uuidParam) id: string, @CurrentStudent() auth: StudentAuth) {
    const doubt = await this.prisma.doubt.findFirst({
      where: { id, userId: auth.user.id },
      include: threadInclude,
    });
    if (!doubt) throw new ApiError(404, 'not_found', 'That question was not found.');
    return shape(doubt);
  }

  /** A follow-up from the student puts the question back in the academy's queue. */
  @Post(':id/replies')
  async reply(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(doubtReplySchema)) body: z.output<typeof doubtReplySchema>,
    @CurrentStudent() auth: StudentAuth,
  ) {
    const doubt = await this.prisma.doubt.findFirst({
      where: { id, userId: auth.user.id },
      select: { id: true, _count: { select: { replies: true } } },
    });
    if (!doubt) throw new ApiError(404, 'not_found', 'That question was not found.');
    if (doubt._count.replies >= MAX_REPLIES) {
      throw ApiError.badRequest('thread_full', 'This conversation is full. Please start a new question.', {
        body: 'Start a new question instead.',
      });
    }
    const now = new Date(this.clock.now());
    await this.prisma.$transaction([
      this.prisma.doubtReply.create({ data: { doubtId: id, body: body.body } }),
      this.prisma.doubt.update({ where: { id }, data: { status: 'OPEN', updatedAt: now } }),
    ]);
    return { ok: true };
  }

  @Post(':id/resolve')
  async resolve(@Param('id', uuidParam) id: string, @CurrentStudent() auth: StudentAuth) {
    const done = await this.prisma.doubt.updateMany({
      where: { id, userId: auth.user.id },
      data: { status: 'RESOLVED', updatedAt: new Date(this.clock.now()) },
    });
    if (!done.count) throw new ApiError(404, 'not_found', 'That question was not found.');
    return { ok: true };
  }
}

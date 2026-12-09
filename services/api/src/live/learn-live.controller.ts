import { Controller, Get, Header, HttpCode, Param, Post, Res, UseGuards } from '@nestjs/common';
import { maskMobile } from '@codeforge/validation';
import type { Response } from 'express';
import { StudentAuthGuard } from '../auth/student-auth.guard.js';
import { Clock } from '../common/clock.js';
import { CurrentStudent, type StudentAuth } from '../common/request-context.js';
import { EntitlementService } from '../commerce/entitlement.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { ContentAccess, ContentAccessGuard, OutlineOnly } from '../learn/content-access.guard.js';
import { RateLimitService } from '../security/rate-limit.service.js';
import { ChatService } from './chat.service.js';
import { LiveService } from './live.service.js';

const RECENT_MS = 6 * 3600_000;

/** Live classes for students (SPEC §2.8): subscribers of the class's course only. */
@Controller('learn/live')
@UseGuards(StudentAuthGuard, ContentAccessGuard)
export class LearnLiveController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementService,
    private readonly live: LiveService,
    private readonly chat: ChatService,
    private readonly rateLimits: RateLimitService,
    private readonly clock: Clock,
  ) {}

  @Get()
  @OutlineOnly()
  async list(@CurrentStudent() auth: StudentAuth) {
    const courseIds = [...(await this.entitlements.activeCourses(auth.user.id)).keys()];
    const now = this.clock.now();
    const select = {
      id: true,
      title: true,
      description: true,
      status: true,
      scheduledStartAt: true,
      scheduledDurationMin: true,
      course: { select: { slug: true, title: true } },
      recordingSubChapter: { select: { id: true, status: true } },
    } as const;
    const [upcoming, past] = await Promise.all([
      this.prisma.liveClass.findMany({
        where: {
          courseId: { in: courseIds },
          status: { in: ['SCHEDULED', 'LIVE', 'CANCELLED'] },
          scheduledStartAt: { gt: new Date(now - RECENT_MS) },
        },
        orderBy: { scheduledStartAt: 'asc' },
        select,
      }),
      this.prisma.liveClass.findMany({
        where: { courseId: { in: courseIds }, status: 'ENDED' },
        orderBy: { scheduledStartAt: 'desc' },
        take: 10,
        select,
      }),
    ]);
    const shape = (c: (typeof upcoming)[number]) => ({
      ...c,
      recordingSubChapter: undefined,
      recording:
        c.recordingSubChapter?.status === 'PUBLISHED'
          ? { subChapterId: c.recordingSubChapter.id }
          : null,
    });
    return { upcoming: upcoming.map(shape), past: past.map(shape) };
  }

  @Get(':id')
  @ContentAccess('liveClass')
  async detail(@Param('id') id: string, @CurrentStudent() auth: StudentAuth) {
    const c = await this.prisma.liveClass.findUniqueOrThrow({
      where: { id },
      include: {
        course: { select: { slug: true, title: true } },
        host: { select: { fullName: true } },
        recordingSubChapter: { select: { id: true, status: true } },
      },
    });
    const removed = await this.prisma.liveRemoval.count({
      where: { liveClassId: id, userId: auth.user.id },
    });
    return {
      id: c.id,
      title: c.title,
      description: c.description,
      status: c.status,
      scheduledStartAt: c.scheduledStartAt,
      scheduledDurationMin: c.scheduledDurationMin,
      actualStartAt: c.actualStartAt,
      course: c.course,
      host: c.host.fullName,
      removed: removed > 0,
      recording:
        c.recordingSubChapter?.status === 'PUBLISHED'
          ? { subChapterId: c.recordingSubChapter.id }
          : null,
    };
  }

  @Get(':id/calendar.ics')
  @ContentAccess('liveClass')
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @Header('Cache-Control', 'private, no-store')
  async calendar(@Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    const live = await this.live.find(id);
    res.setHeader('Content-Disposition', `attachment; filename="codeforge-live-class.ics"`);
    return this.live.ics(live);
  }

  /** LiveKit token: watch and listen only (SPEC §2.8). */
  @Post(':id/token')
  @ContentAccess('liveClass')
  @HttpCode(200)
  async token(@Param('id') id: string, @CurrentStudent() auth: StudentAuth) {
    await this.rateLimits.enforce(`rl:live-token:${auth.user.id}`, 20, 10 * 60);
    const result = await this.live.viewerToken(auth.user, id);
    return {
      ...result,
      watermark: { name: auth.user.fullName, mobile: maskMobile(auth.user.mobile) },
    };
  }

  /** One-time ticket to connect to the chat socket. */
  @Post(':id/chat-ticket')
  @ContentAccess('liveClass')
  @HttpCode(200)
  async chatTicket(@Param('id') id: string, @CurrentStudent() auth: StudentAuth) {
    await this.rateLimits.enforce(`rl:chat-ticket:${auth.user.id}`, 30, 10 * 60);
    const live = await this.live.find(id);
    await this.chat.assertStudentMayJoin(auth.user.id, live);
    return {
      ticket: await this.chat.issueTicket({ kind: 'student', userId: auth.user.id, classId: id }),
    };
  }
}

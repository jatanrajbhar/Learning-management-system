import { Body, Controller, Get, Inject, Patch, UseGuards } from '@nestjs/common';
import { profileUpdateSchema } from '@codeforge/validation';
import type { z } from 'zod';
import { StudentAuthGuard } from '../auth/student-auth.guard.js';
import { ApiError } from '../common/api-error.js';
import { Clock } from '../common/clock.js';
import { CurrentStudent, type StudentAuth } from '../common/request-context.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { activeWhere } from '../commerce/entitlement.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { ProgressService } from '../learn/progress.service.js';

const IST_OFFSET_MS = 5.5 * 3600_000;
const DAY_MS = 24 * 3600_000;
/** A calendar day in IST, as a whole number of days since the epoch. */
const istDay = (d: Date | number) => Math.floor((new Date(d).getTime() + IST_OFFSET_MS) / DAY_MS);

/**
 * Consecutive days (IST) ending today, or yesterday if nothing has been done yet today, on which
 * the student watched a lecture or took a test.
 */
export function studyStreak(days: Set<number>, today: number): { current: number; best: number } {
  let current = 0;
  for (let d = days.has(today) ? today : today - 1; days.has(d); d--) current++;
  let best = 0;
  let run = 0;
  let previous: number | null = null;
  for (const d of [...days].sort((a, b) => a - b)) {
    run = previous !== null && d === previous + 1 ? run + 1 : 1;
    best = Math.max(best, run);
    previous = d;
  }
  return { current, best };
}

/** The student's own details, announcements and a learning-progress overview. */
@Controller('learn')
@UseGuards(StudentAuthGuard)
export class StudentAccountController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly progress: ProgressService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  /** Edit name (until a certificate locks it), mobile number, state and profession. */
  @Patch('account')
  async updateAccount(
    @Body(new ZodPipe(profileUpdateSchema)) body: z.output<typeof profileUpdateSchema>,
    @CurrentStudent() auth: StudentAuth,
  ) {
    const user = auth.user;
    if (user.nameLockedAt && body.fullName !== user.fullName) {
      throw ApiError.badRequest(
        'name_locked',
        'Your name is printed on your certificate and can no longer be changed here. Write to us if it needs a correction.',
        { fullName: 'Your name is locked because it was confirmed for your certificate.' },
      );
    }
    const updated = await this.prisma.user.update({
      where: { id: user.id },
      data: {
        fullName: body.fullName,
        mobile: body.mobile,
        stateCode: body.stateCode,
        profession: body.profession,
      },
    });
    return {
      fullName: updated.fullName,
      mobile: updated.mobile,
      stateCode: updated.stateCode,
      profession: updated.profession,
    };
  }

  /** Every announcement that applies to this student (all students, or one of their courses). */
  @Get('announcements')
  async announcements(@CurrentStudent() auth: StudentAuth) {
    const now = new Date(this.clock.now());
    const entitlements = await this.prisma.entitlement.findMany({
      where: { userId: auth.user.id },
      select: { courseId: true },
    });
    const courseIds = [...new Set(entitlements.map((e) => e.courseId))];
    const rows = await this.prisma.announcement.findMany({
      where: {
        publishedAt: { lte: now },
        AND: [
          { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
          { OR: [{ courseId: null }, { courseId: { in: courseIds } }] },
        ],
      },
      orderBy: { publishedAt: 'desc' },
      take: 100,
      select: {
        id: true,
        title: true,
        body: true,
        publishedAt: true,
        course: { select: { title: true } },
      },
    });
    return {
      announcements: rows.map((a) => ({
        id: a.id,
        title: a.title,
        body: a.body,
        publishedAt: a.publishedAt,
        courseTitle: a.course?.title ?? null,
      })),
    };
  }

  /** Progress by course, every test taken, hours watched and the study streak. */
  @Get('progress')
  async progressOverview(@CurrentStudent() auth: StudentAuth) {
    const userId = auth.user.id;
    const now = new Date(this.clock.now());
    const entitlements = await this.prisma.entitlement.findMany({
      where: { userId, course: { status: 'PUBLISHED' } },
      orderBy: { validUntil: 'desc' },
      include: { course: { select: { id: true, slug: true, title: true } } },
    });
    const seen = new Set<string>();
    const unique = entitlements.filter((e) => !seen.has(e.courseId) && seen.add(e.courseId));
    const courses = await Promise.all(
      unique.map(async (e) => {
        const items = await this.progress.courseItems(userId, e.courseId);
        const required = items.filter((i) => i.isRequired);
        const done = required.filter((i) => i.completed).length;
        const chapters = [...new Set(items.map((i) => i.chapterPosition))].map((n) => {
          const inChapter = required.filter((i) => i.chapterPosition === n);
          return {
            position: n,
            title: items.find((i) => i.chapterPosition === n)!.chapterTitle,
            total: inChapter.length,
            completed: inChapter.filter((i) => i.completed).length,
          };
        });
        const active = (await this.prisma.entitlement.count({
          where: { userId, courseId: e.courseId, ...activeWhere(now) },
        })) > 0;
        return {
          slug: e.course.slug,
          title: e.course.title,
          active,
          validUntil: e.validUntil,
          completed: done,
          total: required.length,
          percent: required.length ? Math.round((done / required.length) * 100) : 0,
          watchedSeconds: items.reduce((sum, i) => sum + i.watchedSeconds, 0),
          chapters,
        };
      }),
    );

    const [attempts, progressRows] = await Promise.all([
      this.prisma.quizAttempt.findMany({
        where: { userId, completedAt: { not: null } },
        orderBy: { completedAt: 'desc' },
        take: 500,
        include: {
          _count: { select: { answers: true } },
          quiz: {
            select: {
              subChapter: {
                select: {
                  id: true,
                  title: true,
                  position: true,
                  chapter: { select: { position: true, course: { select: { slug: true, title: true } } } },
                },
              },
            },
          },
        },
      }),
      this.prisma.lessonProgress.findMany({
        where: { userId },
        select: { watchedSeconds: true, completedAt: true, updatedAt: true },
      }),
    ]);

    const days = new Set<number>();
    for (const p of progressRows) days.add(istDay(p.updatedAt));
    for (const a of attempts) if (a.completedAt) days.add(istDay(a.completedAt));
    const streak = studyStreak(days, istDay(now));

    const scored = attempts.filter((a) => a._count.answers > 0);
    const averagePercent = scored.length
      ? Math.round(
          (scored.reduce((sum, a) => sum + a.correctCount / a._count.answers, 0) / scored.length) *
            100,
        )
      : null;

    return {
      courses,
      stats: {
        hoursWatched: Math.round((progressRows.reduce((s, p) => s + p.watchedSeconds, 0) / 3600) * 10) / 10,
        lecturesCompleted: progressRows.filter((p) => p.completedAt).length,
        testsTaken: attempts.length,
        testsPassed: attempts.filter((a) => a.passed).length,
        averagePercent,
        streak,
        daysActive: days.size,
      },
      attempts: attempts.slice(0, 200).map((a) => {
        const sc = a.quiz.subChapter;
        return {
          id: a.id,
          subChapterId: sc.id,
          courseSlug: sc.chapter.course.slug,
          courseTitle: sc.chapter.course.title,
          label: `${sc.chapter.position}.${sc.position}`,
          title: sc.title,
          attemptNumber: a.attemptNumber,
          correctCount: a.correctCount,
          total: a._count.answers,
          passed: Boolean(a.passed),
          completedAt: a.completedAt,
        };
      }),
    };
  }
}

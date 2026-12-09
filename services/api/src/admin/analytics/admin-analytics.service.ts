import { Injectable } from '@nestjs/common';
import type { Prisma } from '@codeforge/db';
import {
  dailySeries,
  istDay,
  istDayRange,
  istMonth,
  istMonthRange,
  lastIstDays,
  percent,
  rankHardest,
} from '@codeforge/validation';
import { ApiError } from '../../common/api-error.js';
import { Clock } from '../../common/clock.js';
import { activeWhere } from '../../commerce/entitlement.service.js';
import { PrismaService } from '../../database/prisma.service.js';

/** Figures count real students only: test accounts (SPEC §2.7) are left out everywhere. */
const REAL: Prisma.UserWhereInput = { isTest: false, status: { not: 'DELETED' } };
const PAID_STATUSES = ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'] as const;

/** ADMIN dashboard and quiz analytics (SPEC §3). */
@Injectable()
export class AdminAnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  private async money(start: Date, end: Date) {
    const [paid, refunded] = await Promise.all([
      this.prisma.order.aggregate({
        where: { status: { in: [...PAID_STATUSES] }, paidAt: { gte: start, lt: end }, user: REAL },
        _sum: { totalPaise: true },
        _count: true,
      }),
      this.prisma.refund.aggregate({
        where: { status: 'PROCESSED', processedAt: { gte: start, lt: end }, order: { user: REAL } },
        _sum: { amountPaise: true },
      }),
    ]);
    const received = paid._sum.totalPaise ?? 0;
    const refunds = refunded._sum.amountPaise ?? 0;
    return {
      orders: paid._count,
      receivedPaise: received,
      refundedPaise: refunds,
      netPaise: received - refunds,
    };
  }

  async dashboard(days: number) {
    const now = new Date(this.clock.now());
    const today = istDayRange(istDay(now));
    const month = istMonthRange(istMonth(now));
    const week = { start: new Date(today.end.getTime() - 7 * 86_400_000), end: today.end };
    const span = lastIstDays(now, days);
    const from = istDayRange(span[0]!).start;

    const [
      revenueToday,
      revenueMonth,
      activeSubscribers,
      regToday,
      regWeek,
      regMonth,
      completion,
      upcomingLive,
      liveNow,
      enquiries,
      openEnquiries,
      paidRows,
      refundRows,
      regRows,
      learnerRows,
      pending,
    ] = await Promise.all([
      this.money(today.start, today.end),
      this.money(month.start, month.end),
      this.prisma.user.count({ where: { ...REAL, entitlements: { some: activeWhere(now) } } }),
      this.prisma.user.count({
        where: { ...REAL, createdAt: { gte: today.start, lt: today.end } },
      }),
      this.prisma.user.count({ where: { ...REAL, createdAt: { gte: week.start, lt: week.end } } }),
      this.prisma.user.count({
        where: { ...REAL, createdAt: { gte: month.start, lt: month.end } },
      }),
      this.completion(),
      this.prisma.liveClass.findMany({
        where: { status: 'SCHEDULED', scheduledStartAt: { gte: now } },
        orderBy: { scheduledStartAt: 'asc' },
        take: 5,
        select: {
          id: true,
          title: true,
          scheduledStartAt: true,
          scheduledDurationMin: true,
          course: { select: { title: true } },
        },
      }),
      this.prisma.liveClass.findMany({
        where: { status: 'LIVE' },
        select: { id: true, title: true, actualStartAt: true },
      }),
      this.prisma.enquiry.findMany({
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: { id: true, name: true, subject: true, status: true, createdAt: true },
      }),
      this.prisma.enquiry.count({ where: { status: 'NEW' } }),
      this.prisma.order.findMany({
        where: { status: { in: [...PAID_STATUSES] }, paidAt: { gte: from }, user: REAL },
        select: { paidAt: true, totalPaise: true },
      }),
      this.prisma.refund.findMany({
        where: { status: 'PROCESSED', processedAt: { gte: from }, order: { user: REAL } },
        select: { processedAt: true, amountPaise: true },
      }),
      this.prisma.user.findMany({
        where: { ...REAL, createdAt: { gte: from } },
        select: { createdAt: true },
      }),
      this.prisma.watchSession.findMany({
        where: { startedAt: { gte: from }, user: REAL },
        select: { startedAt: true, userId: true },
      }),
      this.prisma.dataRequest.count({ where: { status: 'PENDING' } }),
    ]);

    const viewers = liveNow.length
      ? await this.prisma.liveAttendance.groupBy({
          by: ['liveClassId', 'userId'],
          where: { liveClassId: { in: liveNow.map((l) => l.id) }, leftAt: null },
        })
      : [];

    // Distinct students who played a lecture, per IST day.
    const learnersByDay = new Map<string, Set<string>>();
    for (const w of learnerRows) {
      const d = istDay(w.startedAt);
      if (!learnersByDay.has(d)) learnersByDay.set(d, new Set());
      learnersByDay.get(d)!.add(w.userId);
    }

    return {
      generatedAt: now,
      revenue: { today: revenueToday, month: revenueMonth },
      activeSubscribers,
      registrations: { today: regToday, last7Days: regWeek, month: regMonth },
      completion,
      liveNow: liveNow.map((l) => ({
        ...l,
        viewersNow: viewers.filter((v) => v.liveClassId === l.id).length,
      })),
      upcomingLive,
      enquiries: { open: openEnquiries, recent: enquiries },
      pendingDataRequests: pending,
      series: {
        days,
        revenue: dailySeries(
          span,
          paidRows.map((r) => ({ at: r.paidAt!, value: r.totalPaise })),
        ),
        refunds: dailySeries(
          span,
          refundRows.map((r) => ({ at: r.processedAt!, value: r.amountPaise })),
        ),
        registrations: dailySeries(
          span,
          regRows.map((r) => ({ at: r.createdAt, value: 1 })),
        ),
        learners: span.map((day) => ({ day, value: learnersByDay.get(day)?.size ?? 0 })),
      },
    };
  }

  /**
   * Completion rate per course: students who have finished every required published sub-chapter,
   * out of everyone who has ever had access to the course.
   */
  async completion() {
    const courses = await this.prisma.course.findMany({
      where: { status: 'PUBLISHED' },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, title: true },
    });
    return Promise.all(
      courses.map(async (c) => {
        const required = {
          isRequired: true,
          status: 'PUBLISHED' as const,
          chapter: { courseId: c.id, status: 'PUBLISHED' as const },
        };
        const [totalRequired, students, done] = await Promise.all([
          this.prisma.subChapter.count({ where: required }),
          this.prisma.user.count({
            where: { ...REAL, entitlements: { some: { courseId: c.id } } },
          }),
          this.prisma.lessonProgress.groupBy({
            by: ['userId'],
            where: {
              completedAt: { not: null },
              subChapter: required,
              user: { ...REAL, entitlements: { some: { courseId: c.id } } },
            },
            _count: true,
          }),
        ]);
        const completed = totalRequired ? done.filter((d) => d._count >= totalRequired).length : 0;
        return {
          courseId: c.id,
          title: c.title,
          students,
          completed,
          ratePercent: percent(completed, students),
        };
      }),
    );
  }

  // ---------------------------------------------------------------------------
  // Quiz analytics
  // ---------------------------------------------------------------------------

  async quizzes(courseId: string | undefined, minAnswers: number) {
    const courses = await this.prisma.course.findMany({
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, title: true },
    });
    const id = courseId ?? courses[0]?.id;
    const course = courses.find((c) => c.id === id);
    if (!course) throw new ApiError(404, 'not_found', 'That course was not found.');

    const subs = await this.prisma.subChapter.findMany({
      where: { chapter: { courseId: course.id }, quiz: { isNot: null } },
      orderBy: [{ chapter: { position: 'asc' } }, { position: 'asc' }],
      select: {
        id: true,
        title: true,
        position: true,
        status: true,
        chapter: { select: { position: true } },
        quiz: {
          select: {
            id: true,
            questions: {
              select: {
                id: true,
                prompt: true,
                archivedAt: true,
                options: { select: { id: true, text: true, isCorrect: true } },
              },
            },
          },
        },
      },
    });
    const quizIds = subs.map((s) => s.quiz!.id);
    const [attempts, answers, wrongPicks] = await Promise.all([
      this.prisma.quizAttempt.findMany({
        where: { quizId: { in: quizIds }, completedAt: { not: null }, user: REAL },
        select: {
          quizId: true,
          userId: true,
          passed: true,
          isFirstAttempt: true,
          correctCount: true,
        },
      }),
      this.prisma.attemptAnswer.groupBy({
        by: ['questionId', 'isCorrect'],
        where: { answeredAt: { not: null }, attempt: { quizId: { in: quizIds }, user: REAL } },
        _count: true,
      }),
      this.prisma.attemptAnswer.groupBy({
        by: ['questionId', 'selectedOptionId'],
        where: { isCorrect: false, attempt: { quizId: { in: quizIds }, user: REAL } },
        _count: true,
      }),
    ]);

    const subChapters = subs.map((s) => {
      const mine = attempts.filter((a) => a.quizId === s.quiz!.id);
      const first = mine.filter((a) => a.isFirstAttempt);
      return {
        id: s.id,
        label: `${s.chapter.position}.${s.position}`,
        title: s.title,
        published: s.status === 'PUBLISHED',
        students: new Set(mine.map((a) => a.userId)).size,
        attempts: mine.length,
        passRate: percent(mine.filter((a) => a.passed).length, mine.length),
        firstAttemptPassRate: percent(first.filter((a) => a.passed).length, first.length),
        averageScore: mine.length
          ? Math.round((mine.reduce((t, a) => t + a.correctCount, 0) / mine.length) * 100) / 100
          : null,
        attemptsPerStudent: mine.length
          ? Math.round((mine.length / new Set(mine.map((a) => a.userId)).size) * 10) / 10
          : null,
      };
    });

    const questions = subs.flatMap((s) =>
      s.quiz!.questions.map((q) => {
        const right =
          answers.find((a) => a.questionId === q.id && a.isCorrect === true)?._count ?? 0;
        const wrong =
          answers.find((a) => a.questionId === q.id && a.isCorrect === false)?._count ?? 0;
        const picks = wrongPicks
          .filter((w) => w.questionId === q.id)
          .sort((a, b) => b._count - a._count);
        const top = picks[0];
        return {
          questionId: q.id,
          subChapterId: s.id,
          label: `${s.chapter.position}.${s.position}`,
          subChapterTitle: s.title,
          prompt: q.prompt,
          archived: Boolean(q.archivedAt),
          correctOption: q.options.find((o) => o.isCorrect)?.text ?? '',
          answered: right + wrong,
          wrong,
          commonWrongOption: top
            ? {
                text: q.options.find((o) => o.id === top.selectedOptionId)?.text ?? '',
                count: top._count,
              }
            : null,
        };
      }),
    );

    return {
      course,
      courses,
      minAnswers,
      subChapters,
      hardest: rankHardest(questions, minAnswers),
      // Every question with its figures, for the CSV.
      questions,
    };
  }
}

import { Injectable } from '@nestjs/common';
import type { Prisma } from '@codeforge/db';
import { percent, type StudentListQuery } from '@codeforge/validation';
import { StudentSessionService } from '../../auth/student-session.service.js';
import { ApiError } from '../../common/api-error.js';
import { Clock } from '../../common/clock.js';
import { activeWhere } from '../../commerce/entitlement.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { LeaderboardService } from '../../leaderboard/leaderboard.service.js';
import { ProgressService } from '../../learn/progress.service.js';

export const STUDENT_PAGE = 50;
const EXPORT_LIMIT = 50_000;

/**
 * ADMIN → Students (SPEC §3): the list, the full profile ("student 360°") and the actions staff
 * can take. Every action is a server-side rule; the controller audits each one.
 */
@Injectable()
export class AdminStudentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly sessions: StudentSessionService,
    private readonly lessons: ProgressService,
    private readonly leaderboard: LeaderboardService,
  ) {}

  private now() {
    return new Date(this.clock.now());
  }

  // ---------------------------------------------------------------------------
  // List
  // ---------------------------------------------------------------------------

  where(q: StudentListQuery): Prisma.UserWhereInput {
    const now = this.now();
    const course = q.courseId ? { courseId: q.courseId } : {};
    const and: Prisma.UserWhereInput[] = [
      q.status === 'any' ? { status: { not: 'DELETED' } } : { status: q.status },
    ];
    if (q.access === 'active')
      and.push({ entitlements: { some: { ...course, ...activeWhere(now) } } });
    if (q.access === 'expired') {
      and.push({ entitlements: { some: course } });
      and.push({ entitlements: { none: { ...course, ...activeWhere(now) } } });
    }
    if (q.access === 'none') and.push({ entitlements: { none: course } });
    if (q.access === 'any' && q.courseId) and.push({ entitlements: { some: course } });
    if (q.q) {
      const digits = q.q.replace(/\D/g, '');
      and.push({
        OR: [
          { fullName: { contains: q.q, mode: 'insensitive' } },
          { email: { contains: q.q, mode: 'insensitive' } },
          { referralCode: { equals: q.q.toUpperCase() } },
          ...(digits.length >= 4 ? [{ mobile: { contains: digits } }] : []),
        ],
      });
    }
    return { AND: and };
  }

  async list(q: StudentListQuery, opts: { all?: boolean } = {}) {
    const now = this.now();
    const where = this.where(q);
    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: opts.all ? 0 : (q.page - 1) * STUDENT_PAGE,
        take: opts.all ? EXPORT_LIMIT : STUDENT_PAGE,
        select: {
          id: true,
          fullName: true,
          email: true,
          mobile: true,
          stateCode: true,
          profession: true,
          status: true,
          isTest: true,
          createdAt: true,
          lastLoginAt: true,
          entitlements: {
            where: { revokedAt: null },
            orderBy: { validUntil: 'desc' },
            select: {
              courseId: true,
              validFrom: true,
              validUntil: true,
              course: { select: { title: true } },
            },
          },
          _count: { select: { lessonProgress: { where: { completedAt: { not: null } } } } },
        },
      }),
      this.prisma.user.count({ where }),
    ]);
    return {
      total,
      pageSize: STUDENT_PAGE,
      students: rows.map(({ entitlements, _count, ...u }) => {
        const active = entitlements.filter((e) => e.validFrom <= now && e.validUntil > now);
        return {
          ...u,
          access: active.length ? 'active' : entitlements.length ? 'expired' : 'none',
          courses: [...new Set(active.map((e) => e.course.title))],
          accessUntil: active[0]?.validUntil ?? entitlements[0]?.validUntil ?? null,
          completedSubChapters: _count.lessonProgress,
        };
      }),
    };
  }

  // ---------------------------------------------------------------------------
  // Profile
  // ---------------------------------------------------------------------------

  private async user(id: string) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user || user.status === 'DELETED')
      throw new ApiError(404, 'not_found', 'That student was not found.');
    return user;
  }

  async profile(id: string) {
    const user = await this.user(id);
    const now = this.now();
    const [
      entitlements,
      orders,
      certificates,
      referredBy,
      referred,
      dataRequests,
      courses,
      watch,
      attempts,
      live,
    ] = await Promise.all([
      this.prisma.entitlement.findMany({
        where: { userId: id },
        orderBy: { validUntil: 'desc' },
        include: {
          course: { select: { id: true, title: true } },
          order: { select: { id: true, reference: true } },
          grantedBy: { select: { fullName: true } },
        },
      }),
      this.prisma.order.findMany({
        where: { userId: id, status: { not: 'CREATED' } },
        orderBy: { createdAt: 'desc' },
        include: {
          course: { select: { title: true } },
          coupon: { select: { code: true } },
          invoice: { select: { id: true, invoiceNumber: true } },
          refunds: { where: { status: 'PROCESSED' }, select: { amountPaise: true } },
        },
      }),
      this.prisma.certificate.findMany({
        where: { userId: id },
        orderBy: { issuedAt: 'desc' },
        include: { course: { select: { title: true } } },
      }),
      this.prisma.referral.findUnique({
        where: { refereeId: id },
        include: { referrer: { select: { id: true, fullName: true, email: true } } },
      }),
      this.prisma.referral.findMany({
        where: { referrerId: id },
        orderBy: { createdAt: 'desc' },
        include: { referee: { select: { id: true, fullName: true, email: true } } },
      }),
      this.prisma.dataRequest.findMany({ where: { userId: id }, orderBy: { requestedAt: 'desc' } }),
      this.prisma.course.findMany({
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, title: true, validityDays: true },
      }),
      this.prisma.watchSession.aggregate({ where: { userId: id }, _sum: { secondsWatched: true } }),
      this.prisma.quizAttempt.findMany({
        where: { userId: id, completedAt: { not: null } },
        select: { correctCount: true, passed: true, isFirstAttempt: true },
      }),
      this.prisma.liveAttendance.findMany({
        where: { userId: id },
        select: { joinedAt: true, leftAt: true, liveClassId: true },
      }),
    ]);
    const completed = await this.prisma.lessonProgress.count({
      where: { userId: id, completedAt: { not: null } },
    });
    const first = attempts.filter((a) => a.isFirstAttempt);
    const liveSeconds = live.reduce(
      (s, a) => s + Math.max(0, ((a.leftAt ?? now).getTime() - a.joinedAt.getTime()) / 1000),
      0,
    );

    return {
      student: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        emailVerified: Boolean(user.emailVerifiedAt),
        mobile: user.mobile,
        stateCode: user.stateCode,
        profession: user.profession,
        referralCode: user.referralCode,
        nickname: user.nickname,
        status: user.status,
        blockedAt: user.blockedAt,
        blockedReason: user.blockedReason,
        isTest: user.isTest,
        leaderboardExcluded: user.leaderboardExcluded,
        nameLockedAt: user.nameLockedAt,
        createdAt: user.createdAt,
        lastLoginAt: user.lastLoginAt,
      },
      summary: {
        watchMinutes: Math.round((watch._sum.secondsWatched ?? 0) / 60),
        completedSubChapters: completed,
        quizAttempts: attempts.length,
        passRate: percent(attempts.filter((a) => a.passed).length, attempts.length),
        firstAttemptPoints: first.reduce((s, a) => s + a.correctCount, 0),
        firstAttemptAccuracy: percent(
          first.reduce((s, a) => s + a.correctCount, 0),
          first.length * 3,
        ),
        liveClasses: new Set(live.map((a) => a.liveClassId)).size,
        liveMinutes: Math.round(liveSeconds / 60),
      },
      entitlements: entitlements.map((e) => ({
        id: e.id,
        course: e.course,
        source: e.source,
        validFrom: e.validFrom,
        validUntil: e.validUntil,
        revokedAt: e.revokedAt,
        revokedReason: e.revokedReason,
        note: e.note,
        order: e.order,
        grantedBy: e.grantedBy?.fullName ?? null,
        active: !e.revokedAt && e.validFrom <= now && e.validUntil > now,
      })),
      orders: orders.map((o) => ({
        id: o.id,
        reference: o.reference,
        status: o.status,
        course: o.course.title,
        couponCode: o.coupon?.code ?? null,
        totalPaise: o.totalPaise,
        refundedPaise: o.refunds.reduce((s, r) => s + r.amountPaise, 0),
        createdAt: o.createdAt,
        paidAt: o.paidAt,
        invoice: o.invoice,
      })),
      certificates: certificates.map((c) => ({
        id: c.id,
        number: c.certificateNumber,
        course: c.course.title,
        name: c.nameOnCertificate,
        issuedAt: c.issuedAt,
        revokedAt: c.revokedAt,
        revokedReason: c.revokedReason,
      })),
      referrals: {
        referredBy: referredBy
          ? {
              ...referredBy.referrer,
              status: referredBy.status,
              flagged: referredBy.flagged,
              flagReasons: referredBy.flagReasons,
            }
          : null,
        referred: referred.map((r) => ({
          id: r.id,
          referee: r.referee,
          status: r.status,
          flagged: r.flagged,
          createdAt: r.createdAt,
          subscribedAt: r.subscribedAt,
        })),
      },
      dataRequests,
      courses,
    };
  }

  /** Every sub-chapter of every course the student has access to or has started (SPEC §3 "progress per sub-chapter"). */
  async progress(id: string) {
    await this.user(id);
    const [entitled, started] = await Promise.all([
      this.prisma.entitlement.findMany({ where: { userId: id }, select: { courseId: true } }),
      this.prisma.lessonProgress.findMany({
        where: { userId: id },
        select: { subChapter: { select: { chapter: { select: { courseId: true } } } } },
      }),
    ]);
    const courseIds = [
      ...new Set([
        ...entitled.map((e) => e.courseId),
        ...started.map((s) => s.subChapter.chapter.courseId),
      ]),
    ];
    const [courses, rows, watch, attempts] = await Promise.all([
      this.prisma.course.findMany({
        where: { id: { in: courseIds } },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, title: true },
      }),
      this.prisma.lessonProgress.findMany({ where: { userId: id } }),
      this.prisma.watchSession.groupBy({
        by: ['subChapterId'],
        where: { userId: id },
        _sum: { secondsWatched: true },
        _count: true,
      }),
      this.prisma.quizAttempt.findMany({
        where: { userId: id, completedAt: { not: null } },
        select: {
          correctCount: true,
          passed: true,
          isFirstAttempt: true,
          quiz: { select: { subChapterId: true } },
        },
      }),
    ]);
    const lp = new Map(rows.map((r) => [r.subChapterId, r]));
    const watched = new Map(watch.map((w) => [w.subChapterId, w]));

    return {
      courses: await Promise.all(
        courses.map(async (course) => {
          const items = await this.lessons.courseItems(id, course.id);
          return {
            id: course.id,
            title: course.title,
            subChapters: items.map((i) => {
              const row = lp.get(i.id);
              const mine = attempts.filter((a) => a.quiz.subChapterId === i.id);
              const firstAttempt = mine.find((a) => a.isFirstAttempt);
              return {
                id: i.id,
                label: `${i.chapterPosition}.${i.position}`,
                chapterTitle: i.chapterTitle,
                title: i.title,
                isRequired: i.isRequired,
                hasQuiz: i.hasQuiz,
                state: i.state,
                durationSec: i.durationSec,
                watchedPercent: i.durationSec
                  ? Math.min(100, Math.round((i.watchedSeconds / i.durationSec) * 100))
                  : null,
                lastPositionSec: i.lastPositionSec,
                watchMinutes: Math.round((watched.get(i.id)?._sum.secondsWatched ?? 0) / 60),
                playbackSessions: watched.get(i.id)?._count ?? 0,
                videoCompletedAt: row?.videoCompletedAt ?? null,
                quizPassedAt: row?.quizPassedAt ?? null,
                completedAt: row?.completedAt ?? null,
                failures: row?.consecutiveQuizFailures ?? 0,
                rewatchRequired: row?.rewatchRequired ?? false,
                attempts: mine.length,
                firstAttemptScore: firstAttempt ? firstAttempt.correctCount : null,
              };
            }),
          };
        }),
      ),
    };
  }

  /** Every quiz attempt with every answer: what was asked, what was chosen, what was right. */
  async quizAttempts(id: string) {
    await this.user(id);
    const attempts = await this.prisma.quizAttempt.findMany({
      where: { userId: id },
      orderBy: { startedAt: 'desc' },
      include: {
        quiz: {
          select: {
            subChapter: {
              select: {
                id: true,
                title: true,
                position: true,
                chapter: { select: { position: true, course: { select: { title: true } } } },
              },
            },
          },
        },
        answers: {
          orderBy: { position: 'asc' },
          include: { question: { include: { options: { orderBy: { position: 'asc' } } } } },
        },
      },
    });
    return {
      attempts: attempts.map((a) => {
        const sub = a.quiz.subChapter;
        return {
          id: a.id,
          course: sub.chapter.course.title,
          subChapterId: sub.id,
          label: `${sub.chapter.position}.${sub.position}`,
          title: sub.title,
          attemptNumber: a.attemptNumber,
          isFirstAttempt: a.isFirstAttempt,
          correctCount: a.correctCount,
          passed: a.passed,
          startedAt: a.startedAt,
          completedAt: a.completedAt,
          answers: a.answers.map((ans) => {
            const byId = new Map(ans.question.options.map((o) => [o.id, o]));
            return {
              position: ans.position,
              prompt: ans.question.prompt,
              selected: ans.selectedOptionId
                ? (byId.get(ans.selectedOptionId)?.text ?? null)
                : null,
              correct: ans.question.options.find((o) => o.isCorrect)?.text ?? null,
              isCorrect: ans.isCorrect,
              answeredAt: ans.answeredAt,
              // The options in the order this student saw them.
              shown: ans.optionOrder.map((oid) => byId.get(oid)?.text ?? ''),
            };
          }),
        };
      }),
    };
  }

  /** Sessions, sign-ins, playback and live attendance. */
  async activity(id: string) {
    await this.user(id);
    const [active, sessions, logins, watch, live] = await Promise.all([
      this.sessions.listActive(id),
      this.prisma.userSession.findMany({
        where: { userId: id },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      this.prisma.loginEvent.findMany({
        where: { userId: id },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.prisma.watchSession.findMany({
        where: { userId: id },
        orderBy: { startedAt: 'desc' },
        take: 50,
        include: {
          subChapter: {
            select: { title: true, position: true, chapter: { select: { position: true } } },
          },
        },
      }),
      this.prisma.liveAttendance.findMany({
        where: { userId: id },
        orderBy: { joinedAt: 'desc' },
        take: 50,
        include: { liveClass: { select: { id: true, title: true } } },
      }),
    ]);
    const activeIds = new Set(active.map((s) => s.id));
    return {
      sessions: sessions.map((s) => ({
        id: s.id,
        device: s.deviceLabel,
        userAgent: s.userAgent,
        ipAddress: s.ipAddress,
        createdAt: s.createdAt,
        lastSeenAt: s.lastSeenAt,
        expiresAt: s.expiresAt,
        revokedAt: s.revokedAt,
        revokedReason: s.revokedReason,
        active: activeIds.has(s.id),
      })),
      logins: logins.map((l) => ({
        id: l.id,
        outcome: l.outcome,
        ipAddress: l.ipAddress,
        userAgent: l.userAgent,
        createdAt: l.createdAt,
      })),
      playback: watch.map((w) => ({
        id: w.id,
        label: `${w.subChapter.chapter.position}.${w.subChapter.position}`,
        title: w.subChapter.title,
        startedAt: w.startedAt,
        lastHeartbeatAt: w.lastHeartbeatAt,
        minutes: Math.round((w.secondsWatched / 60) * 10) / 10,
        maxRate: w.maxRateSeen,
      })),
      live: live.map((a) => ({
        id: a.id,
        liveClassId: a.liveClass.id,
        title: a.liveClass.title,
        joinedAt: a.joinedAt,
        leftAt: a.leftAt,
      })),
    };
  }

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  async grant(
    adminId: string,
    userId: string,
    input: { courseId: string; validUntil: Date; note?: string },
  ) {
    await this.user(userId);
    const now = this.now();
    if (input.validUntil <= now)
      throw ApiError.badRequest('date_in_past', 'Choose a date in the future.', {
        validUntil: 'Choose a date in the future.',
      });
    const course = await this.prisma.course.findUnique({ where: { id: input.courseId } });
    if (!course)
      throw ApiError.badRequest('invalid_course', 'Choose a course.', {
        courseId: 'Choose a course.',
      });
    return this.prisma.entitlement.create({
      data: {
        userId,
        courseId: input.courseId,
        source: 'ADMIN_GRANT',
        grantedByAdminId: adminId,
        validFrom: now,
        validUntil: input.validUntil,
        note: input.note || null,
      },
    });
  }

  async extend(userId: string, entitlementId: string, validUntil: Date) {
    const e = await this.entitlement(userId, entitlementId);
    if (e.revokedAt)
      throw ApiError.conflict(
        'revoked',
        'Revoked access cannot be extended. Grant new access instead.',
      );
    if (validUntil <= this.now())
      throw ApiError.badRequest('date_in_past', 'Choose a date in the future.', {
        validUntil: 'Choose a date in the future.',
      });
    if (validUntil <= e.validFrom)
      throw ApiError.badRequest('before_start', 'The end date must be after the start.', {
        validUntil: 'The end date must be after the start.',
      });
    const updated = await this.prisma.entitlement.update({
      where: { id: e.id },
      data: { validUntil },
    });
    return { before: e, after: updated };
  }

  async revokeAccess(userId: string, entitlementId: string, reason: string) {
    const e = await this.entitlement(userId, entitlementId);
    if (e.revokedAt) throw ApiError.conflict('already_revoked', 'This access is already revoked.');
    return this.prisma.entitlement.update({
      where: { id: e.id },
      data: { revokedAt: this.now(), revokedReason: reason },
    });
  }

  private async entitlement(userId: string, id: string) {
    const e = await this.prisma.entitlement.findFirst({ where: { id, userId } });
    if (!e) throw new ApiError(404, 'not_found', 'That access record was not found.');
    return e;
  }

  signOutAll(userId: string) {
    return this.sessions.revokeAll(userId, 'admin_sign_out');
  }

  /** Blocking signs the student out everywhere and takes them off the leaderboard. */
  async block(userId: string, reason: string) {
    const user = await this.user(userId);
    if (user.status === 'BLOCKED')
      throw ApiError.conflict('already_blocked', 'This student is already blocked.');
    await this.prisma.user.update({
      where: { id: userId },
      data: { status: 'BLOCKED', blockedAt: this.now(), blockedReason: reason },
    });
    const signedOut = await this.sessions.revokeAll(userId, 'blocked');
    await this.leaderboard.rebuildAll();
    return { signedOut };
  }

  async unblock(userId: string) {
    const user = await this.user(userId);
    if (user.status !== 'BLOCKED')
      throw ApiError.conflict('not_blocked', 'This student is not blocked.');
    await this.prisma.user.update({
      where: { id: userId },
      data: { status: 'ACTIVE', blockedAt: null, blockedReason: null },
    });
    await this.leaderboard.rebuildAll();
  }

  /**
   * Clears the video record and test status of one sub-chapter so the student takes it again.
   * Quiz attempts stay as history, so points already earned on the leaderboard do not change and
   * the next attempt is not a "first attempt". Later sub-chapters lock again until it is redone.
   */
  async resetProgress(userId: string, subChapterId: string) {
    await this.user(userId);
    const sub = await this.prisma.subChapter.findUnique({
      where: { id: subChapterId },
      select: { id: true, chapter: { select: { courseId: true } } },
    });
    if (!sub) throw new ApiError(404, 'not_found', 'That sub-chapter was not found.');
    const before = await this.lessons.locked(userId, subChapterId, async () => {
      const row = await this.prisma.lessonProgress.findUnique({
        where: { userId_subChapterId: { userId, subChapterId } },
      });
      if (!row)
        throw ApiError.conflict(
          'no_progress',
          'There is no progress to reset for this sub-chapter.',
        );
      await this.prisma.$transaction([
        this.prisma.lessonProgress.delete({ where: { id: row.id } }),
        this.prisma.watchSession.updateMany({
          where: { userId, subChapterId, endedAt: null },
          data: { endedAt: this.now() },
        }),
      ]);
      await this.lessons.dropWorking(userId, subChapterId);
      return row;
    });
    await this.leaderboard.refresh(sub.chapter.courseId);
    return before;
  }

  /**
   * Corrects the student's name (SPEC §3 "correct certificate name"). Certificates already issued
   * keep the old name until they are reissued from the Certificates list.
   */
  async rename(userId: string, fullName: string) {
    const user = await this.user(userId);
    const updated = await this.prisma.user.update({ where: { id: userId }, data: { fullName } });
    const toReissue = await this.prisma.certificate.count({
      where: { userId, revokedAt: null, nameOnCertificate: { not: fullName } },
    });
    return { before: user.fullName, after: updated.fullName, certificatesToReissue: toReissue };
  }
}

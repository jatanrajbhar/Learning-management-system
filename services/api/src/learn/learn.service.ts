import { Injectable } from '@nestjs/common';
import type { User } from '@codeforge/db';
import { SETTING_DEFAULTS } from '@codeforge/validation';
import { ApiError } from '../common/api-error.js';
import { Clock } from '../common/clock.js';
import {
  activeWhere,
  EntitlementService,
  RENEWAL_WINDOW_DAYS,
} from '../commerce/entitlement.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { LeaderboardService } from '../leaderboard/leaderboard.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { ProgressService, type CourseItem } from './progress.service.js';

const PUBLISHED = { status: 'PUBLISHED' as const };
const DAY_MS = 24 * 60 * 60 * 1000;
const label = (i: { chapterPosition: number; position: number }) =>
  `${i.chapterPosition}.${i.position}`;

/** Read models for the LEARN pages: course outline, sub-chapter page, dashboard. */
@Injectable()
export class LearnService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly entitlements: EntitlementService,
    private readonly progress: ProgressService,
    private readonly settings: SettingsService,
    private readonly clock: Clock,
    private readonly leaderboard: LeaderboardService,
  ) {}

  accessState(validUntil: Date | null) {
    if (!validUntil) return { active: false, validUntil: null, canRenew: true };
    return {
      active: true,
      validUntil,
      canRenew: validUntil.getTime() - this.clock.now() <= RENEWAL_WINDOW_DAYS * DAY_MS,
    };
  }

  private summarise(items: CourseItem[]) {
    const required = items.filter((i) => i.isRequired);
    const done = required.filter((i) => i.completed).length;
    return {
      completedRequired: done,
      totalRequired: required.length,
      percent: required.length ? Math.round((done / required.length) * 100) : 0,
    };
  }

  /** Outline for everyone; ids, progress and unlock states only for subscribers (SPEC §2.2). */
  async courseOutline(user: User, slug: string) {
    const course = await this.prisma.course.findFirst({
      where: { slug: slug.slice(0, 120), ...PUBLISHED },
    });
    if (!course) throw new ApiError(404, 'not_found', 'That course was not found.');
    const entitlement = await this.entitlements.active(user.id, course.id);
    const entitled = Boolean(entitlement);
    const items = await this.progress.courseItems(user.id, course.id);
    const chapters = await this.prisma.chapter.findMany({
      where: { courseId: course.id, ...PUBLISHED },
      orderBy: { position: 'asc' },
      select: { position: true, title: true, summary: true },
    });
    const next = entitled ? (items.find((i) => i.isRequired && i.state === 'open') ?? null) : null;
    const resume = entitled
      ? (items.find((i) => i.state === 'open' && i.lastPositionSec > 0 && !i.completed) ?? next)
      : null;
    return {
      slug: course.slug,
      title: course.title,
      subtitle: course.subtitle,
      validityDays: course.validityDays,
      access: this.accessState(entitlement?.validUntil ?? null),
      progress: entitled ? this.summarise(items) : null,
      next: resume
        ? {
            id: resume.id,
            label: label(resume),
            title: resume.title,
            started: resume.lastPositionSec > 0,
          }
        : null,
      chapters: chapters.map((c) => ({
        position: c.position,
        title: c.title,
        summary: c.summary,
        subChapters: items
          .filter((i) => i.chapterPosition === c.position)
          .map((i) => ({
            // Ids are what the player needs to open an item: only for subscribers.
            id: entitled ? i.id : null,
            position: i.position,
            title: i.title,
            kind: i.kind,
            isRequired: i.isRequired,
            durationMinutes: i.durationSec ? Math.max(1, Math.round(i.durationSec / 60)) : null,
            pdfCount: i.pdfCount,
            state: entitled ? i.state : 'locked',
            videoCompleted: entitled && i.videoCompleted,
            quizPassed: entitled && i.quizPassed,
          })),
      })),
    };
  }

  /** The sub-chapter page: lecture, PDFs, test state and the course map. */
  async subChapterView(user: User, subChapterId: string, courseId: string) {
    const items = await this.progress.assertOpen(user.id, subChapterId, courseId);
    const index = items.findIndex((i) => i.id === subChapterId);
    const item = items[index]!;
    const [sub, lp, course, playback, failuresBeforeRewatch] = await Promise.all([
      this.prisma.subChapter.findUniqueOrThrow({
        where: { id: subChapterId },
        include: {
          video: { select: { durationSec: true, status: true } },
          resources: {
            orderBy: { position: 'asc' },
            select: { id: true, title: true, pageCount: true },
          },
          quiz: { select: { id: true, status: true } },
        },
      }),
      this.prisma.lessonProgress.findUnique({
        where: { userId_subChapterId: { userId: user.id, subChapterId } },
      }),
      this.prisma.course.findUniqueOrThrow({
        where: { id: courseId },
        select: { slug: true, title: true },
      }),
      this.progress.playbackSettings(),
      this.settings.get<number>(
        'quiz.failuresBeforeRewatch',
        SETTING_DEFAULTS['quiz.failuresBeforeRewatch'],
      ),
    ]);
    const hasQuiz = sub.quiz?.status === 'PUBLISHED';
    const [attempts, openAttempt] = hasQuiz
      ? await Promise.all([
          this.prisma.quizAttempt.findMany({
            where: { userId: user.id, quizId: sub.quiz!.id, completedAt: { not: null } },
            orderBy: { attemptNumber: 'desc' },
            select: { attemptNumber: true, correctCount: true, passed: true, completedAt: true },
          }),
          this.prisma.quizAttempt.findFirst({
            where: { userId: user.id, quizId: sub.quiz!.id, completedAt: null },
            select: { id: true },
          }),
        ])
      : [[], null];
    const duration = sub.video?.durationSec ?? 0;
    const rewatchRequired = Boolean(lp?.rewatchRequired);
    const videoCompleted = Boolean(lp?.videoCompletedAt) && !rewatchRequired;
    const quizPassed = Boolean(lp?.quizPassedAt);
    const neighbour = (i: CourseItem | undefined) =>
      i ? { id: i.id, label: label(i), title: i.title, state: i.state } : null;

    return {
      id: sub.id,
      label: label(item),
      title: sub.title,
      summary: sub.summary,
      kind: sub.kind,
      isRequired: sub.isRequired,
      course,
      chapter: { position: item.chapterPosition, title: item.chapterTitle },
      video: sub.video ? { durationSec: duration, ready: sub.video.status === 'READY' } : null,
      resources: sub.resources,
      progress: {
        furthestPositionSec: lp?.furthestPositionSec ?? 0,
        lastPositionSec: lp?.lastPositionSec ?? 0,
        watchedPercent: duration
          ? Math.min(100, Math.floor(((lp?.watchedSeconds ?? 0) / duration) * 100))
          : 0,
        videoCompleted,
        quizPassed,
        completed: Boolean(lp?.completedAt),
        rewatchRequired,
      },
      quiz: hasQuiz
        ? {
            passed: quizPassed,
            canStart: videoCompleted && !quizPassed,
            blockedReason: quizPassed
              ? null
              : rewatchRequired
                ? 'rewatch_required'
                : !videoCompleted
                  ? 'video_incomplete'
                  : null,
            consecutiveFailures: lp?.consecutiveQuizFailures ?? 0,
            failuresBeforeRewatch: Number(failuresBeforeRewatch),
            openAttemptId: openAttempt?.id ?? null,
            attempts,
          }
        : null,
      playback,
      nav: { previous: neighbour(items[index - 1]), next: neighbour(items[index + 1]) },
      outline: items.map((i) => ({
        id: i.id,
        label: label(i),
        title: i.title,
        chapterPosition: i.chapterPosition,
        chapterTitle: i.chapterTitle,
        isRequired: i.isRequired,
        state: i.state,
      })),
    };
  }

  /** SPEC §2.12: progress, scores, live classes, announcements, rank and certificates. */
  async dashboard(user: User) {
    const now = new Date(this.clock.now());
    const entitlements = await this.prisma.entitlement.findMany({
      where: { userId: user.id, ...activeWhere(now), course: PUBLISHED },
      orderBy: { validUntil: 'desc' },
      include: { course: { select: { id: true, slug: true, title: true } } },
    });
    const courseIds = [...new Set(entitlements.map((e) => e.courseId))];
    const courses = await Promise.all(
      courseIds.map(async (courseId) => {
        const e = entitlements.find((x) => x.courseId === courseId)!;
        const items = await this.progress.courseItems(user.id, courseId);
        const chapterNumbers = [...new Set(items.map((i) => i.chapterPosition))];
        const next = items.find((i) => i.isRequired && i.state === 'open') ?? null;
        return {
          slug: e.course.slug,
          title: e.course.title,
          validUntil: e.validUntil,
          progress: this.summarise(items),
          next: next ? { id: next.id, label: label(next), title: next.title } : null,
          chapters: chapterNumbers.map((n) => {
            const inChapter = items.filter((i) => i.chapterPosition === n && i.isRequired);
            return {
              position: n,
              title: items.find((i) => i.chapterPosition === n)!.chapterTitle,
              total: inChapter.length,
              completed: inChapter.filter((i) => i.completed).length,
            };
          }),
        };
      }),
    );

    const [continueWatching, recentScores, upcomingLive, announcements, certificates] =
      await Promise.all([
        this.prisma.lessonProgress.findMany({
          where: {
            userId: user.id,
            completedAt: null,
            lastPositionSec: { gt: 0 },
            subChapter: { ...PUBLISHED, chapter: { ...PUBLISHED, courseId: { in: courseIds } } },
          },
          orderBy: { updatedAt: 'desc' },
          take: 3,
          include: {
            subChapter: {
              include: {
                video: { select: { durationSec: true } },
                chapter: {
                  select: { position: true, course: { select: { slug: true, title: true } } },
                },
              },
            },
          },
        }),
        this.prisma.quizAttempt.findMany({
          where: { userId: user.id, completedAt: { not: null } },
          orderBy: { completedAt: 'desc' },
          take: 5,
          include: {
            quiz: {
              select: {
                subChapter: {
                  select: {
                    id: true,
                    title: true,
                    position: true,
                    chapter: { select: { position: true, course: { select: { slug: true } } } },
                  },
                },
              },
            },
          },
        }),
        this.prisma.liveClass.findMany({
          where: {
            courseId: { in: courseIds },
            status: { in: ['SCHEDULED', 'LIVE'] },
            scheduledStartAt: { gt: new Date(now.getTime() - 3 * 3600_000) },
          },
          orderBy: { scheduledStartAt: 'asc' },
          take: 3,
          select: {
            id: true,
            title: true,
            scheduledStartAt: true,
            scheduledDurationMin: true,
            status: true,
          },
        }),
        this.prisma.announcement.findMany({
          where: {
            publishedAt: { lte: now },
            AND: [
              { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
              { OR: [{ courseId: null }, { courseId: { in: courseIds } }] },
            ],
          },
          orderBy: { publishedAt: 'desc' },
          take: 3,
          select: { id: true, title: true, body: true, publishedAt: true },
        }),
        this.prisma.certificate.findMany({
          where: { userId: user.id, revokedAt: null },
          orderBy: { issuedAt: 'desc' },
          select: { certificateNumber: true, issuedAt: true, course: { select: { title: true } } },
        }),
      ]);

    return {
      courses,
      continueWatching: continueWatching.map((p) => ({
        subChapterId: p.subChapterId,
        courseSlug: p.subChapter.chapter.course.slug,
        courseTitle: p.subChapter.chapter.course.title,
        label: `${p.subChapter.chapter.position}.${p.subChapter.position}`,
        title: p.subChapter.title,
        lastPositionSec: p.lastPositionSec,
        durationSec: p.subChapter.video?.durationSec ?? null,
        videoCompleted: Boolean(p.videoCompletedAt),
      })),
      recentScores: recentScores.map((a) => ({
        subChapterId: a.quiz.subChapter.id,
        courseSlug: a.quiz.subChapter.chapter.course.slug,
        label: `${a.quiz.subChapter.chapter.position}.${a.quiz.subChapter.position}`,
        title: a.quiz.subChapter.title,
        attemptNumber: a.attemptNumber,
        correctCount: a.correctCount,
        passed: Boolean(a.passed),
        completedAt: a.completedAt,
      })),
      upcomingLive,
      announcements,
      certificates: certificates.map((c) => ({
        number: c.certificateNumber,
        issuedAt: c.issuedAt,
        courseTitle: c.course.title,
      })),
      // A finished course whose certificate waits for the student to confirm their name.
      certificateNameNeeded:
        !user.nameLockedAt &&
        courses.some(
          (c) =>
            c.progress.totalRequired > 0 &&
            c.progress.completedRequired === c.progress.totalRequired,
        ),
      leaderboard: await Promise.all(
        entitlements
          .filter((e, i, all) => all.findIndex((x) => x.courseId === e.courseId) === i)
          .map(async (e) => {
            const board = await this.leaderboard.read(e.courseId, 'all', user.id);
            return {
              courseSlug: e.course.slug,
              courseTitle: e.course.title,
              total: board.total,
              rank: board.me?.rank ?? null,
              points: board.me?.points ?? 0,
            };
          }),
      ),
    };
  }
}

import { Injectable } from '@nestjs/common';
import type { Prisma, User } from '@codeforge/db';
import {
  applyHeartbeat,
  coveredSeconds,
  HEARTBEAT_INTERVAL_SEC,
  isVideoComplete,
  maskMobile,
  mergeSegments,
  SETTING_DEFAULTS,
  unlockStates,
  type Segment,
  type UnlockState,
} from '@codeforge/validation';
import { randomUUID } from 'node:crypto';
import { ApiError } from '../common/api-error.js';
import { Clock } from '../common/clock.js';
import { PrismaService } from '../database/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { VideoProviderService, type PlaybackSource } from '../video/video-provider.service.js';

const PUBLISHED = { status: 'PUBLISHED' as const };
const TTL_SEC = 3 * 3600;
const FLUSH_EVERY_MS = 30_000;

/** One sub-chapter in course order, with the student's progress. */
export interface CourseItem {
  id: string;
  chapterPosition: number;
  chapterTitle: string;
  position: number;
  title: string;
  kind: string;
  isRequired: boolean;
  durationSec: number | null;
  hasQuiz: boolean;
  pdfCount: number;
  videoCompleted: boolean;
  quizPassed: boolean;
  completed: boolean;
  state: UnlockState;
  lastPositionSec: number;
  watchedSeconds: number;
}

/** Live working copy of a student's progress on one video (Redis), flushed to Postgres. */
interface Working {
  segments: Segment[];
  furthest: number;
  lastPos: number;
  elapsed: number;
  lastCountedAt: number;
  lastFlushAt: number;
  durationSec: number;
}

interface SessionState {
  userId: string;
  subChapterId: string;
  courseId: string;
  lastPos: number;
  lastAt: number;
  elapsed: number;
  maxRate: number;
}

const wsKey = (id: string) => `ws:${id}`;
const lpKey = (userId: string, subId: string) => `lp:${userId}:${subId}`;
const lockKey = (userId: string, subId: string) => `lp:lock:${userId}:${subId}`;

/**
 * Video progress and sequential unlocking (SPEC §2.5). The player reports every 10 seconds; the
 * server alone decides what counts as watched, what is complete and what is unlocked. Heartbeats
 * update a working copy in Redis (plan decision D10) under a short per-student lock, written to
 * Postgres every 30 seconds, on completion and when the session ends.
 */
@Injectable()
export class ProgressService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly settings: SettingsService,
    private readonly video: VideoProviderService,
    private readonly clock: Clock,
  ) {}

  async playbackSettings() {
    const [maxSpeed, pauseOnHiddenTab] = await Promise.all([
      this.settings.get<number>('playback.maxSpeed', SETTING_DEFAULTS['playback.maxSpeed']),
      this.settings.get<boolean>(
        'playback.pauseOnHiddenTab',
        SETTING_DEFAULTS['playback.pauseOnHiddenTab'],
      ),
    ]);
    return { maxSpeed: Number(maxSpeed), pauseOnHiddenTab: Boolean(pauseOnHiddenTab) };
  }

  // -------------------------------------------------------------------------
  // Course state and unlocking
  // -------------------------------------------------------------------------

  /** Every published sub-chapter in order, with progress and unlock state for this student. */
  async courseItems(userId: string, courseId: string): Promise<CourseItem[]> {
    const chapters = await this.prisma.chapter.findMany({
      where: { courseId, ...PUBLISHED },
      orderBy: { position: 'asc' },
      include: {
        subChapters: {
          where: PUBLISHED,
          orderBy: { position: 'asc' },
          include: {
            video: { select: { durationSec: true } },
            quiz: { select: { status: true } },
            _count: { select: { resources: true } },
            lessonProgress: { where: { userId } },
          },
        },
      },
    });
    const flat = chapters.flatMap((c) =>
      c.subChapters.map((s) => {
        const p = s.lessonProgress[0];
        const hasQuiz = s.quiz?.status === 'PUBLISHED';
        return {
          id: s.id,
          chapterPosition: c.position,
          chapterTitle: c.title,
          position: s.position,
          title: s.title,
          kind: s.kind,
          isRequired: s.isRequired,
          durationSec: s.video?.durationSec ?? null,
          hasQuiz,
          pdfCount: s._count.resources,
          videoCompleted: Boolean(p?.videoCompletedAt),
          quizPassed: Boolean(p?.quizPassedAt),
          completed: Boolean(p?.completedAt),
          lastPositionSec: p?.lastPositionSec ?? 0,
          watchedSeconds: p?.watchedSeconds ?? 0,
        };
      }),
    );
    const states = unlockStates(flat);
    return flat.map((i) => ({ ...i, state: states.get(i.id)! }));
  }

  /** 403 `locked` unless the sub-chapter is open to this student; returns the course items. */
  async assertOpen(userId: string, subChapterId: string, courseId: string): Promise<CourseItem[]> {
    const items = await this.courseItems(userId, courseId);
    const item = items.find((i) => i.id === subChapterId);
    if (!item) throw new ApiError(404, 'not_found', 'That item was not found.');
    if (item.state === 'locked') {
      const blocker = items.find((i) => i.isRequired && i.state === 'open');
      throw ApiError.forbidden(
        'locked',
        blocker
          ? `Complete ${blocker.chapterPosition}.${blocker.position} “${blocker.title}” first: watch the lecture and pass its test.`
          : 'Complete the earlier sub-chapters first.',
      );
    }
    return items;
  }

  // -------------------------------------------------------------------------
  // Playback sessions and heartbeats
  // -------------------------------------------------------------------------

  async startSession(
    user: User,
    subChapterId: string,
    courseId: string,
    userAgent: string | undefined,
  ) {
    await this.assertOpen(user.id, subChapterId, courseId);
    const sub = await this.prisma.subChapter.findUniqueOrThrow({
      where: { id: subChapterId },
      include: { video: true },
    });
    if (!sub.video || sub.video.status !== 'READY') {
      throw ApiError.conflict('video_not_ready', 'This lecture is not available yet.');
    }
    const now = this.clock.now();
    const working = await this.loadWorking(user.id, subChapterId, sub.video.durationSec);
    const session = await this.prisma.watchSession.create({
      data: {
        userId: user.id,
        subChapterId,
        userAgent: userAgent?.slice(0, 300) ?? null,
        startedAt: new Date(now),
        lastHeartbeatAt: new Date(now),
      },
    });
    // Resume where the student left off, unless they had reached the end.
    const resumeAt = working.lastPos >= sub.video.durationSec - 5 ? 0 : working.lastPos;
    const state: SessionState = {
      userId: user.id,
      subChapterId,
      courseId,
      lastPos: resumeAt,
      lastAt: now,
      elapsed: 0,
      maxRate: 1,
    };
    await this.redis.client.set(wsKey(session.id), JSON.stringify(state), 'EX', TTL_SEC);

    const settings = await this.playbackSettings();
    const watermark = `${user.fullName} · ${maskMobile(user.mobile)}`;
    const source: PlaybackSource = await this.video.playbackSource(
      sub.video,
      { watermark },
      `/api/learn/watch-sessions/${session.id}/stream`,
    );
    return {
      sessionId: session.id,
      source,
      durationSec: sub.video.durationSec,
      resumeAt,
      furthest: Math.floor(working.furthest),
      heartbeatSeconds: HEARTBEAT_INTERVAL_SEC,
      ...settings,
      watermark: { name: user.fullName, mobile: maskMobile(user.mobile) },
    };
  }

  /** The video file for a development session (the session id is the access check). */
  async sessionVideoKey(userId: string, sessionId: string): Promise<string> {
    const state = await this.session(sessionId, userId);
    const sub = await this.prisma.subChapter.findUniqueOrThrow({
      where: { id: state.subChapterId },
      include: { video: true },
    });
    if (!sub.video || sub.video.provider !== 'DEV_LOCAL')
      throw new ApiError(404, 'not_found', 'Not found.');
    return sub.video.externalId;
  }

  private async session(sessionId: string, userId: string): Promise<SessionState> {
    const raw = await this.redis.client.get(wsKey(sessionId));
    if (!raw) {
      throw new ApiError(
        410,
        'session_expired',
        'The player was idle for too long. Reload the page to continue.',
      );
    }
    const state = JSON.parse(raw) as SessionState;
    if (state.userId !== userId) throw new ApiError(404, 'not_found', 'Not found.');
    return state;
  }

  async heartbeat(
    userId: string,
    sessionId: string,
    body: { position: number; rate: number; playing: boolean },
  ) {
    const state = await this.session(sessionId, userId);
    const { maxSpeed } = await this.playbackSettings();
    return this.locked(userId, state.subChapterId, async () => {
      const sub = await this.prisma.subChapter.findUniqueOrThrow({
        where: { id: state.subChapterId },
        select: { video: { select: { durationSec: true } } },
      });
      const durationSec = sub.video?.durationSec ?? 0;
      const working = await this.loadWorking(userId, state.subChapterId, durationSec);
      const now = this.clock.now();
      // Real time is counted once per student and video, even with two tabs open.
      const since = Math.max(state.lastAt, working.lastCountedAt);
      const realSeconds = Math.max(0, (now - since) / 1000);

      const r = applyHeartbeat({
        previousPosition: state.lastPos,
        position: body.position,
        realSeconds,
        playing: body.playing,
        maxSpeed,
        furthest: working.furthest,
        durationSec,
      });
      working.segments = mergeSegments(working.segments, r.segment);
      working.elapsed += r.elapsed;
      working.furthest = r.furthest;
      working.lastPos = r.acceptedPosition;
      working.lastCountedAt = now;
      state.lastPos = r.acceptedPosition;
      state.lastAt = now;
      state.elapsed += r.elapsed;
      state.maxRate = Math.max(state.maxRate, body.rate);

      const watchedSeconds = coveredSeconds(working.segments, durationSec);
      const complete = isVideoComplete({
        watchedSeconds,
        elapsedSeconds: working.elapsed,
        durationSec,
        maxSpeed,
      });
      const progress = await this.prisma.lessonProgress.findUnique({
        where: { userId_subChapterId: { userId, subChapterId: state.subChapterId } },
        select: { videoCompletedAt: true, rewatchRequired: true },
      });
      const newlyComplete = complete && (!progress?.videoCompletedAt || progress.rewatchRequired);
      if (newlyComplete || now - working.lastFlushAt >= FLUSH_EVERY_MS) {
        await this.flush(userId, state.subChapterId, working, { sessionId, state, complete });
      } else {
        await this.saveWorking(userId, state.subChapterId, working);
      }
      await this.redis.client.set(wsKey(sessionId), JSON.stringify(state), 'EX', TTL_SEC);

      // "videoCompleted" means the test may be taken: watched, and no rewatch outstanding.
      const rewatchRequired = Boolean(progress?.rewatchRequired) && !newlyComplete;
      const videoCompleted =
        newlyComplete || (Boolean(progress?.videoCompletedAt) && !rewatchRequired);
      return {
        acceptedPosition: r.acceptedPosition,
        furthest: Math.floor(working.furthest),
        seekBlocked: r.seekBlocked,
        maxSpeed,
        watchedPercent: durationSec
          ? Math.min(100, Math.floor((watchedSeconds / durationSec) * 100))
          : 0,
        videoCompleted,
        rewatchRequired,
      };
    });
  }

  /** Called when the player closes (pagehide): writes the working copy to Postgres. */
  async endSession(userId: string, sessionId: string): Promise<void> {
    const state = await this.session(sessionId, userId).catch(() => null);
    if (!state) return;
    await this.locked(userId, state.subChapterId, async () => {
      const raw = await this.redis.client.get(lpKey(userId, state.subChapterId));
      if (raw) {
        await this.flush(userId, state.subChapterId, JSON.parse(raw) as Working, {
          sessionId,
          state,
          complete: false,
          ended: true,
        });
      }
    });
    await this.redis.client.del(wsKey(sessionId));
  }

  /**
   * Forgets the Redis copy after a quiz failure resets the watched record for a rewatch. Call it
   * inside locked(), so no heartbeat can write the old record back.
   */
  async dropWorking(userId: string, subChapterId: string): Promise<void> {
    await this.redis.client.del(lpKey(userId, subChapterId));
  }

  // -------------------------------------------------------------------------

  private async loadWorking(
    userId: string,
    subChapterId: string,
    durationSec: number,
  ): Promise<Working> {
    const raw = await this.redis.client.get(lpKey(userId, subChapterId));
    if (raw) return JSON.parse(raw) as Working;
    const p = await this.prisma.lessonProgress.findUnique({
      where: { userId_subChapterId: { userId, subChapterId } },
    });
    const now = this.clock.now();
    return {
      segments: (p?.watchedSegments as Segment[] | undefined) ?? [],
      furthest: p?.furthestPositionSec ?? 0,
      lastPos: p?.lastPositionSec ?? 0,
      elapsed: p?.elapsedSeconds ?? 0,
      lastCountedAt: 0,
      lastFlushAt: now,
      durationSec,
    };
  }

  private saveWorking(userId: string, subChapterId: string, working: Working) {
    return this.redis.client.set(
      lpKey(userId, subChapterId),
      JSON.stringify(working),
      'EX',
      TTL_SEC,
    );
  }

  private async flush(
    userId: string,
    subChapterId: string,
    working: Working,
    ctx: { sessionId: string; state: SessionState; complete: boolean; ended?: boolean },
  ): Promise<void> {
    const now = new Date(this.clock.now());
    const watchedSeconds = coveredSeconds(working.segments, working.durationSec);
    const values = {
      furthestPositionSec: Math.floor(working.furthest),
      lastPositionSec: Math.floor(working.lastPos),
      watchedSegments: working.segments as unknown as Prisma.InputJsonValue,
      watchedSeconds,
      elapsedSeconds: Math.round(working.elapsed),
    };
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.lessonProgress.upsert({
        where: { userId_subChapterId: { userId, subChapterId } },
        create: { userId, subChapterId, ...values },
        update: values,
      });
      if (ctx.complete && (!existing.videoCompletedAt || existing.rewatchRequired)) {
        const quiz = await tx.quiz.findUnique({
          where: { subChapterId },
          select: { status: true },
        });
        const noQuiz = quiz?.status !== 'PUBLISHED';
        await tx.lessonProgress.update({
          where: { id: existing.id },
          data: {
            videoCompletedAt: existing.videoCompletedAt ?? now,
            rewatchRequired: false,
            consecutiveQuizFailures: existing.rewatchRequired
              ? 0
              : existing.consecutiveQuizFailures,
            // A sub-chapter without a test is complete with its video (optional items, D1).
            ...(noQuiz && !existing.completedAt ? { completedAt: now } : {}),
          },
        });
      }
      await tx.watchSession.update({
        where: { id: ctx.sessionId },
        data: {
          lastHeartbeatAt: now,
          secondsWatched: Math.round(ctx.state.elapsed),
          maxRateSeen: ctx.state.maxRate,
          ...(ctx.ended ? { endedAt: now } : {}),
        },
      });
    });
    working.lastFlushAt = now.getTime();
    await this.saveWorking(userId, subChapterId, working);
  }

  /** Runs fn while holding the per-student, per-video progress lock (shared with heartbeats). */
  async locked<T>(userId: string, subChapterId: string, fn: () => Promise<T>): Promise<T> {
    const key = lockKey(userId, subChapterId);
    const token = randomUUID();
    for (let i = 0; i < 40; i++) {
      if (await this.redis.client.set(key, token, 'PX', 5000, 'NX')) {
        try {
          return await fn();
        } finally {
          // Release only our own lock.
          await this.redis.client.eval(
            "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
            1,
            key,
            token,
          );
        }
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new ApiError(503, 'busy', 'Progress is being saved. Please try again.');
  }
}

import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  displayName,
  istMonth,
  istMonthRange,
  leaderboardEntry,
  rankLeaderboard,
  type ApiEnv,
  type FirstAttempt,
  type RankedEntry,
} from '@codeforge/validation';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { Clock } from '../common/clock.js';
import { API_ENV } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { RedisService } from '../redis/redis.service.js';

const TOP = 50;
const QUEUE = 'leaderboard';
const MONTH_TTL_SEC = 40 * 86_400;

interface Cached {
  rank: number;
  points: number;
  attempts: number;
  completed: number;
  accuracy: number;
}

const key = (courseId: string, period: string) => `lb:${courseId}:${period}`;

/**
 * Leaderboard (SPEC §2.7, D6). PostgreSQL is the source of truth; each course's ranking is cached
 * in Redis as a sorted set (member = student, score = position) plus a hash of figures. The cache
 * is refreshed after every first attempt and rebuilt nightly. Test accounts, excluded students and
 * blocked or deleted accounts never appear; staff are not students and never appear.
 */
@Injectable()
export class LeaderboardService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(LeaderboardService.name);
  private queue?: Queue;
  private worker?: Worker;
  private connections: Redis[] = [];

  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly clock: Clock,
  ) {}

  async onModuleInit(): Promise<void> {
    if (this.env.EMAIL_DELIVERY !== 'queue') return;
    const connection = () => {
      const r = new Redis(this.env.REDIS_URL, { maxRetriesPerRequest: null });
      this.connections.push(r);
      return r;
    };
    this.queue = new Queue(QUEUE, { connection: connection() });
    // Nightly rebuild at 02:30 Indian time.
    await this.queue.upsertJobScheduler(
      'nightly',
      { pattern: '30 2 * * *', tz: 'Asia/Kolkata' },
      { name: 'rebuild' },
    );
    this.worker = new Worker(QUEUE, () => this.rebuildAll(), { connection: connection() });
    this.worker.on('failed', (_job, error) =>
      this.logger.warn(`Leaderboard rebuild failed: ${error.message}`),
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
    await Promise.all(this.connections.map((c) => c.quit().catch(() => undefined)));
  }

  currentMonth(): string {
    return istMonth(new Date(this.clock.now()));
  }

  /** Computes a ranking from PostgreSQL. `period` is "all" or an IST month ("2026-11"). */
  async compute(courseId: string, period: string): Promise<RankedEntry[]> {
    const range = period === 'all' ? null : istMonthRange(period);
    const inRange = range ? { gte: range.start, lt: range.end } : { not: null };
    const eligibleUser = {
      isTest: false,
      leaderboardExcluded: false,
      status: 'ACTIVE' as const,
      deletedAt: null,
    };
    const inCourse = { chapter: { courseId } };

    const [attempts, completions] = await Promise.all([
      this.prisma.quizAttempt.findMany({
        where: {
          isFirstAttempt: true,
          completedAt: inRange,
          quiz: { subChapter: inCourse },
          user: eligibleUser,
        },
        select: { userId: true, correctCount: true, completedAt: true },
      }),
      this.prisma.lessonProgress.groupBy({
        by: ['userId'],
        where: { completedAt: inRange, subChapter: inCourse, user: eligibleUser },
        _count: true,
      }),
    ]);

    const byUser = new Map<string, FirstAttempt[]>();
    for (const a of attempts) {
      const list = byUser.get(a.userId) ?? [];
      list.push({ correct: a.correctCount, completedAt: a.completedAt! });
      byUser.set(a.userId, list);
    }
    const completedBy = new Map(completions.map((c) => [c.userId, c._count]));
    const entries = [...byUser].map(([userId, list]) =>
      leaderboardEntry(userId, list, completedBy.get(userId) ?? 0)!,
    );
    return rankLeaderboard(entries);
  }

  /** Writes a ranking to Redis in one step (built under a temporary key, then renamed). */
  private async store(courseId: string, period: string, ranked: RankedEntry[]) {
    const k = key(courseId, period);
    const tmp = `${k}:building:${this.clock.now()}`;
    const multi = this.redis.client.multi();
    if (ranked.length) {
      multi.zadd(tmp, ...ranked.flatMap((e, i) => [i, e.userId]));
      multi.hset(
        `${tmp}:data`,
        Object.fromEntries(
          ranked.map((e) => [
            e.userId,
            JSON.stringify({
              rank: e.rank,
              points: e.points,
              attempts: e.attempts,
              completed: e.completed,
              accuracy: e.accuracy,
            } satisfies Cached),
          ]),
        ),
      );
      multi.rename(tmp, k);
      multi.rename(`${tmp}:data`, `${k}:data`);
    } else {
      multi.del(k, `${k}:data`);
    }
    multi.set(`${k}:built`, String(this.clock.now()));
    if (period !== 'all')
      multi
        .expire(k, MONTH_TTL_SEC)
        .expire(`${k}:data`, MONTH_TTL_SEC)
        .expire(`${k}:built`, MONTH_TTL_SEC);
    await multi.exec();
  }

  /** After a first attempt: all-time and this month for the course. */
  async refresh(courseId: string): Promise<void> {
    for (const period of ['all', this.currentMonth()]) {
      await this.store(courseId, period, await this.compute(courseId, period));
    }
  }

  async rebuildAll(): Promise<{ courses: number }> {
    const courses = await this.prisma.course.findMany({ select: { id: true } });
    for (const c of courses) await this.refresh(c.id);
    return { courses: courses.length };
  }

  /** Top 50 plus the student's own position, wherever it is (SPEC §2.7). */
  /** `staff` adds user ids to each row for ADMIN; students never receive other students' ids. */
  async read(courseId: string, period: 'all' | 'month', userId: string | null, staff = false) {
    const p = period === 'all' ? 'all' : this.currentMonth();
    const k = key(courseId, p);
    if (!(await this.redis.client.exists(`${k}:built`))) {
      await this.store(courseId, p, await this.compute(courseId, p));
    }
    const [ids, total] = await Promise.all([
      this.redis.client.zrange(k, 0, TOP - 1),
      this.redis.client.zcard(k),
    ]);
    const lookup = userId && !ids.includes(userId) ? [...ids, userId] : ids;
    const raw = lookup.length ? await this.redis.client.hmget(`${k}:data`, ...lookup) : [];
    const figures = new Map(
      lookup.map((id, i) => [id, raw[i] ? (JSON.parse(raw[i]!) as Cached) : null]),
    );
    const users = await this.prisma.user.findMany({
      where: { id: { in: lookup } },
      select: { id: true, fullName: true, nickname: true },
    });
    const name = new Map(users.map((u) => [u.id, displayName(u.fullName, u.nickname)]));
    const row = (id: string) => {
      const f = figures.get(id)!;
      return {
        ...f,
        accuracy: Math.round(f.accuracy * 1000) / 10,
        name: name.get(id) ?? 'Student',
        me: id === userId,
        ...(staff ? { userId: id } : {}),
      };
    };
    return {
      period: p,
      total,
      top: ids.filter((id) => figures.get(id)).map(row),
      me: userId && figures.get(userId) ? row(userId) : null,
      builtAt: new Date(Number(await this.redis.client.get(`${k}:built`))),
    };
  }
}

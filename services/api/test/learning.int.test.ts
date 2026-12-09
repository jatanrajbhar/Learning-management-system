import type { ApiEnv } from '@codeforge/validation';
import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Clock } from '../src/common/clock.js';
import { API_ENV } from '../src/config/env.js';
import { StorageService } from '../src/storage/storage.service.js';
import { VideoProviderService } from '../src/video/video-provider.service.js';
import {
  ADMIN_ORIGIN,
  browser,
  createAdmin,
  createHarness,
  resetState,
  STUDENT,
  type Harness,
} from './harness.js';

let h: Harness;
let storage: StorageService;
let clock: Clock;
let now = Date.now();

beforeAll(async () => {
  h = await createHarness();
  storage = h.app.get(StorageService);
  await storage.ensureBucket();
  void h.app.get<ApiEnv>(API_ENV);
  clock = h.app.get(Clock);
  clock.now = () => now;
});
afterAll(() => h.close());

type Agent = ReturnType<typeof browser>;

interface Ids {
  courseId: string;
  slug: string;
  s11: string;
  s12: string;
  s21: string;
  optional: string;
  resource11: string;
  resource12: string;
}
let ids: Ids;

/** A 6-question pool; option 0 of each question is correct. */
const pool = (sub: string) => ({
  create: {
    status: 'PUBLISHED' as const,
    questions: {
      create: Array.from({ length: 6 }, (_, q) => ({
        position: q + 1,
        prompt: `${sub} question ${q + 1}`,
        explanation: `Explanation for ${sub} question ${q + 1}`,
        options: {
          create: Array.from({ length: 4 }, (_, o) => ({
            position: o + 1,
            text: `Option ${o + 1}`,
            isCorrect: o === 0,
          })),
        },
      })),
    },
  },
});

const video = (externalId: string, durationSec: number) => ({
  create: {
    provider: 'DEV_LOCAL' as const,
    externalId,
    title: externalId,
    durationSec,
    status: 'READY' as const,
  },
});

const PDF_SOURCE = async () => {
  const doc = await PDFDocument.create();
  doc.addPage([595, 842]);
  doc.addPage([595, 842]);
  return Buffer.from(await doc.save());
};

async function seed() {
  const course = await h.prisma.course.create({
    data: {
      slug: 'full-stack-web-development',
      title: 'Full-Stack Web Development — Foundation',
      description: 'x',
      status: 'PUBLISHED',
      pricePaise: 1_499_900,
      validityDays: 365,
      chapters: {
        create: [
          {
            position: 1,
            title: 'JavaScript essentials',
            status: 'PUBLISHED',
            subChapters: {
              create: [
                {
                  position: 1,
                  title: 'Closures',
                  status: 'PUBLISHED',
                  video: video('dev/videos/t-1-1.mp4', 120),
                  quiz: pool('1.1'),
                  resources: {
                    create: {
                      title: 'Notes 1.1',
                      fileKey: 'test/notes-1-1.pdf',
                      fileSizeBytes: 1000,
                    },
                  },
                },
                {
                  position: 2,
                  title: 'Promises',
                  status: 'PUBLISHED',
                  video: video('dev/videos/t-1-2.mp4', 60),
                  quiz: pool('1.2'),
                  resources: {
                    create: {
                      title: 'Notes 1.2',
                      fileKey: 'test/notes-1-1.pdf',
                      fileSizeBytes: 1000,
                    },
                  },
                },
                {
                  position: 3,
                  title: 'Live recording',
                  status: 'PUBLISHED',
                  kind: 'LIVE_RECORDING',
                  isRequired: false,
                  video: video('dev/videos/t-rec.mp4', 60),
                },
              ],
            },
          },
          {
            position: 2,
            title: 'React fundamentals',
            status: 'PUBLISHED',
            subChapters: {
              create: {
                position: 1,
                title: 'Components and JSX',
                status: 'PUBLISHED',
                video: video('dev/videos/t-2-1.mp4', 60),
                quiz: pool('2.1'),
              },
            },
          },
        ],
      },
    },
    include: { chapters: { include: { subChapters: { include: { resources: true } } } } },
  });
  await storage.put('test/notes-1-1.pdf', await PDF_SOURCE(), 'application/pdf');
  const [c1, c2] = course.chapters.sort((a, b) => a.position - b.position);
  const subs1 = c1!.subChapters.sort((a, b) => a.position - b.position);
  ids = {
    courseId: course.id,
    slug: course.slug,
    s11: subs1[0]!.id,
    s12: subs1[1]!.id,
    optional: subs1[2]!.id,
    s21: c2!.subChapters[0]!.id,
    resource11: subs1[0]!.resources[0]!.id,
    resource12: subs1[1]!.resources[0]!.id,
  };
}

async function subscriber(): Promise<{ b: Agent; userId: string }> {
  const b = browser(h);
  expect((await b.post('/v1/auth/register', STUDENT)).status).toBe(201);
  const user = await h.prisma.user.findUniqueOrThrow({ where: { email: STUDENT.email } });
  await h.prisma.entitlement.create({
    data: {
      userId: user.id,
      courseId: ids.courseId,
      source: 'ADMIN_GRANT',
      validFrom: new Date(now - 1000),
      validUntil: new Date(now + 30 * 86_400_000),
    },
  });
  return { b, userId: user.id };
}

/** Plays a video from its resume point to the end at `speed`, one heartbeat per 10 real seconds. */
async function watch(b: Agent, subId: string, speed = 1.5, opts: { stopAt?: number } = {}) {
  const start = await b.post(`/v1/learn/sub-chapters/${subId}/playback`);
  expect(start.status, JSON.stringify(start.body)).toBe(201);
  const { sessionId, durationSec, resumeAt } = start.body as {
    sessionId: string;
    durationSec: number;
    resumeAt: number;
  };
  let position = resumeAt;
  const end = opts.stopAt ?? durationSec;
  let last: Record<string, unknown> = {};
  while (position < end) {
    now += 10_000;
    position = Math.min(end, position + 10 * speed);
    const hb = await b.post(`/v1/learn/watch-sessions/${sessionId}/heartbeat`, {
      position,
      rate: speed,
      playing: true,
    });
    expect(hb.status, JSON.stringify(hb.body)).toBe(200);
    last = hb.body;
  }
  return { sessionId, last };
}

/** Answers every question of an attempt: `correct` of them right, in order. */
async function takeQuiz(b: Agent, subId: string, correct: number) {
  const started = await b.post(`/v1/learn/sub-chapters/${subId}/quiz`);
  expect(started.status, JSON.stringify(started.body)).toBe(200);
  const attempt = started.body as {
    id: string;
    questions: { position: number; prompt: string; options: { id: string; text: string }[] }[];
  };
  const results = [];
  for (const q of attempt.questions) {
    const right = await h.prisma.questionOption.findFirstOrThrow({
      where: { isCorrect: true, question: { prompt: q.prompt, archivedAt: null } },
    });
    const wrong = q.options.find((o) => o.id !== right.id)!;
    const pick = results.length < correct ? right.id : wrong.id;
    const res = await b.post(`/v1/learn/quiz-attempts/${attempt.id}/answers`, {
      position: q.position,
      optionId: pick,
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    results.push(res.body);
  }
  return { attempt, results, final: results[results.length - 1].attempt };
}

const state = async (b: Agent) => {
  const outline = await b.get(`/v1/learn/courses/${ids.slug}`);
  const map = new Map<string, string>();
  for (const c of outline.body.chapters) for (const s of c.subChapters) map.set(s.id, s.state);
  return map;
};

beforeEach(async () => {
  now = Date.now();
  await resetState(h);
  await seed();
});

// ---------------------------------------------------------------------------

describe('sequential unlocking (SPEC §2.5)', () => {
  it('opens only the first sub-chapter; later ones, their PDFs and the next chapter stay locked', async () => {
    const { b } = await subscriber();
    const s = await state(b);
    expect(s.get(ids.s11)).toBe('open');
    expect(s.get(ids.s12)).toBe('locked');
    expect(s.get(ids.s21)).toBe('locked');
    expect(s.get(ids.optional)).toBe('open'); // optional recordings sit outside the order (D1)

    for (const path of [
      `/v1/learn/sub-chapters/${ids.s12}`,
      `/v1/learn/resources/${ids.resource12}/file`,
    ]) {
      const res = await b.get(path);
      expect(res.status, path).toBe(403);
      expect(res.body.code).toBe('locked');
      expect(res.body.message).toMatch(/Complete 1\.1/);
    }
    expect((await b.post(`/v1/learn/sub-chapters/${ids.s12}/playback`)).body.code).toBe('locked');
  });

  it('unlocks the next sub-chapter only after the video is complete AND the test is passed', async () => {
    const { b } = await subscriber();
    await watch(b, ids.s11);
    expect((await state(b)).get(ids.s12)).toBe('locked');
    await takeQuiz(b, ids.s11, 2);
    expect((await state(b)).get(ids.s12)).toBe('open');
    // The first sub-chapter of chapter 2 waits for the whole of chapter 1.
    expect((await state(b)).get(ids.s21)).toBe('locked');
    await watch(b, ids.s12);
    await takeQuiz(b, ids.s12, 3);
    const s = await state(b);
    expect(s.get(ids.s12)).toBe('completed');
    expect(s.get(ids.s21)).toBe('open');
  });
});

describe('video progress (SPEC §2.5)', () => {
  it('completes at the maximum speed with real elapsed time', async () => {
    const { b } = await subscriber();
    const { last } = await watch(b, ids.s11, 1.5);
    expect(last).toMatchObject({ videoCompleted: true, seekBlocked: false, watchedPercent: 100 });
    const lp = await h.prisma.lessonProgress.findFirstOrThrow();
    expect(lp.videoCompletedAt).not.toBeNull();
    expect(lp.watchedSeconds).toBe(120);
    expect(lp.elapsedSeconds).toBe(80);
  });

  it('blocks seeking past the furthest watched point; rewinding is fine', async () => {
    const { b } = await subscriber();
    const { sessionId } = await watch(b, ids.s11, 1, { stopAt: 30 });
    now += 2000;
    const jump = await b.post(`/v1/learn/watch-sessions/${sessionId}/heartbeat`, {
      position: 110,
      rate: 1,
      playing: true,
    });
    expect(jump.body).toMatchObject({
      seekBlocked: true,
      acceptedPosition: 30,
      videoCompleted: false,
    });
    now += 2000;
    const back = await b.post(`/v1/learn/watch-sessions/${sessionId}/heartbeat`, {
      position: 5,
      rate: 1,
      playing: true,
    });
    expect(back.body).toMatchObject({ seekBlocked: false, acceptedPosition: 5 });
  });

  it('does not count playback faster than the admin maximum, or heartbeats faster than real time', async () => {
    const { b } = await subscriber();
    // 2× when the maximum is 1.5×: every interval is refused.
    const fast = await watch(b, ids.s11, 2);
    expect(fast.last.videoCompleted).toBe(false);

    // Faked heartbeats: plausible positions but sent one real second apart. (The per-minute
    // heartbeat limit would stop this early; clear it to test the elapsed-time rule itself.)
    const limitKey = `rl:heartbeat:${(await h.prisma.user.findFirstOrThrow()).id}`;
    await h.redis.client.del(limitKey);
    const start = await b.post(`/v1/learn/sub-chapters/${ids.s11}/playback`);
    let position = 0;
    let body: Record<string, unknown> = {};
    for (let i = 0; i < 200 && position < 120; i++) {
      now += 1000;
      if (i % 30 === 29) await h.redis.client.del(limitKey);
      position = Math.min(120, position + 2.5);
      body = (
        await b.post(`/v1/learn/watch-sessions/${start.body.sessionId}/heartbeat`, {
          position,
          rate: 1.5,
          playing: true,
        })
      ).body;
    }
    expect(body.videoCompleted).toBe(false);
    expect((await h.prisma.lessonProgress.findFirstOrThrow()).videoCompletedAt).toBeNull();
  });

  it('two tabs playing at once do not count real time twice', async () => {
    const { b } = await subscriber();
    const one = (await b.post(`/v1/learn/sub-chapters/${ids.s11}/playback`)).body
      .sessionId as string;
    const two = (await b.post(`/v1/learn/sub-chapters/${ids.s11}/playback`)).body
      .sessionId as string;
    for (let step = 1; step <= 6; step++) {
      now += 10_000;
      await b.post(`/v1/learn/watch-sessions/${one}/heartbeat`, {
        position: step * 15,
        rate: 1.5,
        playing: true,
      });
      await b.post(`/v1/learn/watch-sessions/${two}/heartbeat`, {
        position: step * 15,
        rate: 1.5,
        playing: true,
      });
    }
    await b.post(`/v1/learn/watch-sessions/${one}/end`);
    const lp = await h.prisma.lessonProgress.findFirstOrThrow();
    expect(lp.elapsedSeconds).toBeLessThanOrEqual(60);
  });

  it('resumes from the last position after the player closes', async () => {
    const { b } = await subscriber();
    const { sessionId } = await watch(b, ids.s11, 1, { stopAt: 40 });
    expect((await b.post(`/v1/learn/watch-sessions/${sessionId}/end`)).status).toBe(204);
    const page = await b.get(`/v1/learn/sub-chapters/${ids.s11}`);
    expect(page.body.progress).toMatchObject({
      lastPositionSec: 40,
      furthestPositionSec: 40,
      videoCompleted: false,
    });
    const again = await b.post(`/v1/learn/sub-chapters/${ids.s11}/playback`);
    expect(again.body).toMatchObject({
      resumeAt: 40,
      furthest: 40,
      maxSpeed: 1.5,
      heartbeatSeconds: 10,
    });
    expect(again.body.watermark.mobile).toBe('98XXXXX001');
  });

  it('blocks the no-DRM development video in production unless DEMO_MODE is on', async () => {
    const env = h.app.get<ApiEnv>(API_ENV);
    const video = h.app.get(VideoProviderService);
    const original = { nodeEnv: env.NODE_ENV, demoMode: env.DEMO_MODE };
    const subject = { provider: 'DEV_LOCAL' as const, externalId: 'dev/videos/t-1-1.mp4' };
    try {
      env.NODE_ENV = 'production';
      env.DEMO_MODE = false;
      await expect(
        video.playbackSource(subject, { watermark: 'x' }, 'https://x/stream'),
      ).rejects.toThrow('not available yet');
      env.DEMO_MODE = true;
      await expect(
        video.playbackSource(subject, { watermark: 'x' }, 'https://x/stream'),
      ).resolves.toMatchObject({ kind: 'simulated' });
    } finally {
      env.NODE_ENV = original.nodeEnv;
      env.DEMO_MODE = original.demoMode;
    }
  });

  it('plays a development MP4 from storage with byte ranges, or a silent timer when there is none', async () => {
    const { b } = await subscriber();
    const silent = await b.post(`/v1/learn/sub-chapters/${ids.s11}/playback`);
    expect(silent.body.source).toEqual({ kind: 'simulated' });

    await storage.put('dev/videos/t-1-1.mp4', Buffer.alloc(4096, 7), 'video/mp4');
    const file = await b.post(`/v1/learn/sub-chapters/${ids.s11}/playback`);
    expect(file.body.source.kind).toBe('file');
    const range = await b.agent
      .get(`/v1/learn/watch-sessions/${file.body.sessionId}/stream`)
      .set('Range', 'bytes=0-1023')
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(range.status).toBe(206);
    expect(range.headers['content-range']).toBe('bytes 0-1023/4096');
    expect((range.body as Buffer).length).toBe(1024);
    await storage.delete('dev/videos/t-1-1.mp4');

    // Someone else's session does not exist for them.
    const other = browser(h);
    await other.post('/v1/auth/register', {
      ...STUDENT,
      email: 'other@example.com',
      mobile: '98200 00002',
    });
    expect((await other.get(`/v1/learn/watch-sessions/${file.body.sessionId}/stream`)).status).toBe(
      404,
    );
  });
});

describe('the test after each video (SPEC §2.6)', () => {
  it('opens only after the video is complete', async () => {
    const { b } = await subscriber();
    const res = await b.post(`/v1/learn/sub-chapters/${ids.s11}/quiz`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('video_incomplete');
  });

  it('draws 3 of the 6, never sends the answers in advance, and checks and locks each answer', async () => {
    const { b } = await subscriber();
    await watch(b, ids.s11);
    const started = await b.post(`/v1/learn/sub-chapters/${ids.s11}/quiz`);
    expect(started.body.questions).toHaveLength(3);
    const text = JSON.stringify(started.body);
    expect(text).not.toMatch(/isCorrect|correctOptionId|explanation/);
    expect(new Set(started.body.questions.map((q: { prompt: string }) => q.prompt)).size).toBe(3);

    // Re-opening returns the same unfinished attempt.
    expect((await b.post(`/v1/learn/sub-chapters/${ids.s11}/quiz`)).body.id).toBe(started.body.id);

    const q1 = started.body.questions[0];
    const right = await h.prisma.questionOption.findFirstOrThrow({
      where: { isCorrect: true, question: { prompt: q1.prompt } },
    });
    const wrong = q1.options.find((o: { id: string }) => o.id !== right.id);
    const answer = await b.post(`/v1/learn/quiz-attempts/${started.body.id}/answers`, {
      position: 1,
      optionId: wrong.id,
    });
    expect(answer.body).toMatchObject({ isCorrect: false, correctOptionId: right.id });
    expect(answer.body.explanation).toMatch(/Explanation for 1\.1/);
    expect(
      (
        await b.post(`/v1/learn/quiz-attempts/${started.body.id}/answers`, {
          position: 1,
          optionId: right.id,
        })
      ).body.code,
    ).toBe('already_answered');

    // An option from another question is refused.
    const foreign = started.body.questions[1].options[0].id;
    expect(
      (
        await b.post(`/v1/learn/quiz-attempts/${started.body.id}/answers`, {
          position: 3,
          optionId: foreign,
        })
      ).status,
    ).toBe(400);
  });

  it('passes with 2 of 3; a correct answer shows no explanation; a passed test cannot be retaken', async () => {
    const { b } = await subscriber();
    await watch(b, ids.s11);
    const { results, final } = await takeQuiz(b, ids.s11, 2);
    expect(results[0]).toMatchObject({ isCorrect: true, explanation: null });
    expect(final).toEqual({ correctCount: 2, passed: true, rewatchRequired: false });
    expect((await b.post(`/v1/learn/sub-chapters/${ids.s11}/quiz`)).body.code).toBe(
      'already_passed',
    );
    const attempt = await h.prisma.quizAttempt.findFirstOrThrow();
    expect(attempt).toMatchObject({
      isFirstAttempt: true,
      attemptNumber: 1,
      correctCount: 2,
      passed: true,
    });
  });

  it('fails with 1 of 3, gives a fresh draw, and requires a rewatch after 3 failures in a row', async () => {
    const { b } = await subscriber();
    await watch(b, ids.s11);
    const first = await takeQuiz(b, ids.s11, 1);
    expect(first.final).toEqual({ correctCount: 1, passed: false, rewatchRequired: false });
    await takeQuiz(b, ids.s11, 0);
    const third = await takeQuiz(b, ids.s11, 1);
    expect(third.final).toEqual({ correctCount: 1, passed: false, rewatchRequired: true });

    const blocked = await b.post(`/v1/learn/sub-chapters/${ids.s11}/quiz`);
    expect(blocked.body.code).toBe('rewatch_required');
    expect((await state(b)).get(ids.s12)).toBe('locked');

    // Watching again (in full, in real time) reopens the test.
    const page = await b.get(`/v1/learn/sub-chapters/${ids.s11}`);
    expect(page.body.quiz).toMatchObject({
      canStart: false,
      blockedReason: 'rewatch_required',
      consecutiveFailures: 3,
    });
    const replay = await b.post(`/v1/learn/sub-chapters/${ids.s11}/playback`);
    expect(replay.body.resumeAt).toBe(0);
    await watch(b, ids.s11);
    const fourth = await takeQuiz(b, ids.s11, 3);
    expect(fourth.final.passed).toBe(true);
    const attempts = await h.prisma.quizAttempt.findMany({ orderBy: { attemptNumber: 'asc' } });
    expect(attempts.map((a) => a.isFirstAttempt)).toEqual([true, false, false, false]);
  });

  it('the admin setting changes the number of failures before a rewatch', async () => {
    await h.prisma.setting.create({ data: { key: 'quiz.failuresBeforeRewatch', value: 1 } });
    h.settings.invalidate();
    const { b } = await subscriber();
    await watch(b, ids.s11);
    expect((await takeQuiz(b, ids.s11, 0)).final.rewatchRequired).toBe(true);
  });
});

describe('study PDFs and the dashboard', () => {
  it('stamps every page of a study PDF for the student', async () => {
    const { b } = await subscriber();
    const res = await b.agent
      .get(`/v1/learn/resources/${ids.resource11}/file`)
      .set('Origin', 'http://localhost:3001')
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('private, no-store');
    const stamped = await PDFDocument.load(res.body as Buffer);
    expect(stamped.getPageCount()).toBe(2);
    for (const page of stamped.getPages()) {
      const fonts = page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict);
      const names = fonts
        .keys()
        .map((k) => String(fonts.lookup(k, PDFDict).get(PDFName.of('BaseFont'))));
      expect(
        names.some((n) => n.includes('IBMPlexSans')),
        'stamp font on every page',
      ).toBe(true);
    }
    expect((res.body as Buffer).length).toBeGreaterThan((await PDF_SOURCE()).length);
  });

  it('shows progress, the next step, continue-watching and recent scores', async () => {
    const { b } = await subscriber();
    await watch(b, ids.s11);
    await takeQuiz(b, ids.s11, 3);
    await watch(b, ids.s12, 1, { stopAt: 20 });
    const res = await b.get('/v1/learn/dashboard');
    expect(res.status).toBe(200);
    expect(res.body.courses[0]).toMatchObject({
      slug: ids.slug,
      progress: { completedRequired: 1, totalRequired: 3, percent: 33 },
      next: { id: ids.s12, label: '1.2' },
    });
    expect(res.body.courses[0].chapters).toEqual([
      { position: 1, title: 'JavaScript essentials', total: 2, completed: 1 },
      { position: 2, title: 'React fundamentals', total: 1, completed: 0 },
    ]);
    expect(res.body.recentScores[0]).toMatchObject({ label: '1.1', correctCount: 3, passed: true });
  });
});

// ---------------------------------------------------------------------------

async function staffAgent(permissions: string[]): Promise<Agent> {
  const email = 'support@codeforge.local';
  const password = 'Staff-Password-2026';
  await createAdmin(h, { email, password, role: 'Support', permissions });
  const b = browser(h, ADMIN_ORIGIN);
  const res = await b.post('/v1/admin/auth/login', { email, password });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return b;
}

/** Completes every required sub-chapter (1.1, 1.2, 2.1) the honest way. */
async function finishCourse(b: Agent) {
  for (const sub of [ids.s11, ids.s12, ids.s21]) {
    await watch(b, sub);
    await takeQuiz(b, sub, 3);
  }
}

describe('certificates (SPEC §2.10)', () => {
  let env: ApiEnv;
  beforeAll(() => {
    env = h.app.get<ApiEnv>(API_ENV);
    env.ADMIN_REQUIRE_TOTP = false;
  });
  afterAll(() => {
    env.ADMIN_REQUIRE_TOTP = true;
  });

  it('waits for the name to be confirmed, then issues a numbered certificate with a QR verification link', async () => {
    const { b } = await subscriber();
    await finishCourse(b);
    expect(await h.prisma.certificate.count()).toBe(0);
    const before = await b.get('/v1/learn/certificates');
    expect(before.body).toMatchObject({
      fullName: STUDENT.fullName,
      nameConfirmed: false,
      certificates: [],
    });
    expect(before.body.pending).toEqual([
      { courseId: ids.courseId, title: 'Full-Stack Web Development — Foundation' },
    ]);

    const confirm = await b.post('/v1/learn/certificates/confirm-name', {
      fullName: 'Aditi  Rao ',
    });
    expect(confirm.status, JSON.stringify(confirm.body)).toBe(200);
    const again = await b.post('/v1/learn/certificates/confirm-name', { fullName: 'Someone Else' });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('name_locked');

    const list = (await b.get('/v1/learn/certificates')).body;
    expect(list.nameConfirmed).toBe(true);
    expect(list.pending).toEqual([]);
    expect(list.certificates).toHaveLength(1);
    const cert = list.certificates[0];
    expect(cert.number).toBe(`CFA-${new Date().getUTCFullYear()}-000001`);
    expect(cert.name).toBe('Aditi Rao');
    expect(cert.verifyUrl).toMatch(/\/verify\/[A-Za-z0-9_-]{16}$/);

    const pdf = await b.get(`/v1/learn/certificates/${cert.id}/pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    const doc = await PDFDocument.load(pdf.body as Buffer);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getWidth()).toBeGreaterThan(doc.getPage(0).getHeight());

    const [mail] = h.mail.to(STUDENT.email).filter((m) => /certificate/i.test(m.subject));
    expect(mail, 'certificate email').toBeDefined();
    expect(mail!.attachments?.[0]?.filename).toMatch(/CFA-\d{4}-000001\.pdf$/);

    const verificationId = cert.verifyUrl.split('/').pop();
    const verify = await browser(h).get(`/v1/public/certificates/${verificationId}`);
    expect(verify.body).toMatchObject({
      status: 'valid',
      holderName: 'Aditi Rao',
      certificateNumber: cert.number,
    });

    // Another student cannot download it.
    const other = browser(h);
    await other.post('/v1/auth/register', {
      ...STUDENT,
      email: 'other@example.com',
      mobile: '98200 00009',
    });
    expect((await other.get(`/v1/learn/certificates/${cert.id}/pdf`)).status).toBe(404);
  });

  it('issues automatically on the last pass once the name is already confirmed', async () => {
    const { b } = await subscriber();
    await b.post('/v1/learn/certificates/confirm-name', { fullName: 'Aditi Rao' });
    await watch(b, ids.s11);
    await takeQuiz(b, ids.s11, 3);
    expect(await h.prisma.certificate.count()).toBe(0);
    await watch(b, ids.s12);
    await takeQuiz(b, ids.s12, 2);
    await watch(b, ids.s21);
    await takeQuiz(b, ids.s21, 2);
    expect(await h.prisma.certificate.count()).toBe(1);
    // The optional live recording is not required.
    expect(await h.prisma.lessonProgress.count({ where: { subChapterId: ids.optional } })).toBe(0);
  });

  it('ADMIN revokes (shown on public verification) and reissues with a corrected name', async () => {
    const { b } = await subscriber();
    await b.post('/v1/learn/certificates/confirm-name', { fullName: 'Aditi Rao' });
    await finishCourse(b);
    const cert = await h.prisma.certificate.findFirstOrThrow();
    const admin = await staffAgent(['students.read', 'students.write', 'settings.write']);

    expect(
      (await admin.post(`/v1/admin/certificates/${cert.id}/revoke`, { reason: 'x' })).status,
    ).toBe(400);
    const revoked = await admin.post(`/v1/admin/certificates/${cert.id}/revoke`, {
      reason: 'Name spelt wrongly.',
    });
    expect(revoked.status).toBe(200);
    expect(
      (await browser(h).get(`/v1/public/certificates/${cert.verificationId}`)).body,
    ).toMatchObject({
      status: 'revoked',
      certificateNumber: cert.certificateNumber,
    });
    const gone = await b.get(`/v1/learn/certificates/${cert.id}/pdf`);
    expect(gone.status).toBe(410);

    const re = await admin.post(`/v1/admin/certificates/${cert.id}/reissue`, {
      fullName: 'Aditi R. Rao',
    });
    expect(re.status, JSON.stringify(re.body)).toBe(201);
    expect(re.body.number).toMatch(/-000002$/);
    const fresh = await h.prisma.certificate.findUniqueOrThrow({ where: { id: re.body.id } });
    expect(fresh).toMatchObject({
      nameOnCertificate: 'Aditi R. Rao',
      replacesId: cert.id,
      revokedAt: null,
    });
    expect(
      (await h.prisma.user.findFirstOrThrow({ where: { email: STUDENT.email } })).fullName,
    ).toBe('Aditi R. Rao');
    expect(
      (await browser(h).get(`/v1/public/certificates/${fresh.verificationId}`)).body.status,
    ).toBe('valid');

    const list = await admin.get('/v1/admin/certificates?status=revoked');
    expect(list.body.total).toBe(1);
    expect((await admin.get(`/v1/admin/certificates/${fresh.id}/pdf`)).status).toBe(200);
    const preview = await admin.get('/v1/admin/certificates/preview.pdf');
    expect(preview.status).toBe(200);
    expect(preview.headers['content-type']).toBe('application/pdf');

    // Branding images must really be PNG or JPEG.
    const notImage = await admin.agent
      .post('/v1/admin/certificates/branding/signature')
      .set('Origin', ADMIN_ORIGIN)
      .attach('file', Buffer.from('%PDF-1.7 not an image'), 'sig.png');
    expect(notImage.status).toBe(400);
    expect(
      await h.prisma.auditLog.count({ where: { action: { startsWith: 'certificate.' } } }),
    ).toBe(2);
  });
});

describe('leaderboard (SPEC §2.7)', () => {
  let seq = 0;
  async function person(fullName: string, extra: Record<string, unknown> = {}) {
    seq += 1;
    return h.prisma.user.create({
      data: {
        email: `p${seq}@example.com`,
        passwordHash: 'x',
        fullName,
        mobile: `+9198200100${String(seq).padStart(2, '0')}`,
        stateCode: '27',
        profession: 'SOFTWARE_DEVELOPER',
        referralCode: `TEST${String(seq).padStart(4, '0')}`,
        ...extra,
      },
    });
  }
  /** A first attempt on 1.1 finished at `at`, and the sub-chapter completed when it passed. */
  async function firstAttempt(userId: string, correct: number, at: Date) {
    const quiz = await h.prisma.quiz.findUniqueOrThrow({ where: { subChapterId: ids.s11 } });
    await h.prisma.quizAttempt.create({
      data: {
        userId,
        quizId: quiz.id,
        attemptNumber: 1,
        isFirstAttempt: true,
        startedAt: at,
        completedAt: at,
        correctCount: correct,
        passed: correct >= 2,
      },
    });
    if (correct >= 2) {
      await h.prisma.lessonProgress.create({
        data: {
          userId,
          subChapterId: ids.s11,
          videoCompletedAt: at,
          quizPassedAt: at,
          completedAt: at,
        },
      });
    }
  }

  let env: ApiEnv;
  beforeAll(() => {
    env = h.app.get<ApiEnv>(API_ENV);
    env.ADMIN_REQUIRE_TOTP = false;
  });
  afterAll(() => {
    env.ADMIN_REQUIRE_TOTP = true;
  });

  it('ranks first attempts with the tie-breaks, hides excluded and test accounts, and has a monthly view', async () => {
    const { b, userId } = await subscriber();
    const earlier = new Date(now - 3_600_000);
    const bina = await person('Bina Shah');
    await firstAttempt(bina.id, 3, earlier); // same as Aditi, but reached earlier
    const chetan = await person('Chetan Iyer', { leaderboardExcluded: true });
    await firstAttempt(chetan.id, 3, earlier);
    const dev = await person('Dev Test', { isTest: true });
    await firstAttempt(dev.id, 3, earlier);
    const esha = await person('Esha Nair');
    await firstAttempt(esha.id, 1, new Date(now - 40 * 86_400_000)); // last month

    // Aditi's own first attempt refreshes the cached board.
    await watch(b, ids.s11);
    await takeQuiz(b, ids.s11, 3);
    const all = await b.get(`/v1/learn/leaderboard?course=${ids.slug}`);
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(3);
    expect(all.body.top.map((r: { name: string; rank: number }) => [r.rank, r.name])).toEqual([
      [1, 'Bina S.'],
      [2, 'Aditi R.'],
      [3, 'Esha N.'],
    ]);
    expect(all.body.me).toMatchObject({ rank: 2, points: 3, accuracy: 100, me: true });
    expect(JSON.stringify(all.body)).not.toContain(bina.id);
    expect(JSON.stringify(all.body)).not.toContain('@example.com');

    const month = await b.get(`/v1/learn/leaderboard?course=${ids.slug}&period=month`);
    expect(month.body.top.map((r: { name: string }) => r.name)).toEqual(['Bina S.', 'Aditi R.']);

    // A retake never changes points.
    expect(await h.prisma.quizAttempt.count({ where: { userId } })).toBe(1);

    // Nickname replaces the default display name.
    const nick = await b.patch('/v1/learn/profile', { nickname: 'Async Awaiter' });
    expect(nick.body).toEqual({ nickname: 'Async Awaiter', shownAs: 'Async Awaiter' });
    expect((await b.patch('/v1/learn/profile', { nickname: '<b>' })).status).toBe(400);
    const named = await b.get(`/v1/learn/leaderboard?course=${ids.slug}`);
    expect(named.body.me.name).toBe('Async Awaiter');

    // ADMIN excludes Bina; the board is rebuilt at once.
    const admin = await staffAgent(['students.read', 'students.write']);
    const excluded = await admin.post(`/v1/admin/students/${bina.id}/leaderboard-exclusion`, {
      excluded: true,
    });
    expect(excluded.body).toEqual({ id: bina.id, excluded: true });
    const after = await b.get(`/v1/learn/leaderboard?course=${ids.slug}`);
    expect(after.body.me.rank).toBe(1);
    const staffView = await admin.get(`/v1/admin/leaderboard?courseId=${ids.courseId}`);
    expect(staffView.status).toBe(200);
    expect(staffView.body.excluded.map((u: { fullName: string }) => u.fullName).sort()).toEqual([
      'Bina Shah',
      'Chetan Iyer',
    ]);
    expect(staffView.body.people.map((u: { email: string }) => u.email)).toContain(STUDENT.email);
    expect((await admin.post('/v1/admin/leaderboard/rebuild')).status).toBe(200);
    expect(
      await h.prisma.auditLog.count({ where: { action: { startsWith: 'leaderboard.' } } }),
    ).toBe(2);
  });

  it('builds the board from the database when the cache is empty (e.g. after a Redis restart)', async () => {
    await subscriber();
    const bina = await person('Bina Shah');
    await firstAttempt(bina.id, 2, new Date(now - 1000));
    const b2 = browser(h);
    await b2.post('/v1/auth/register', {
      ...STUDENT,
      email: 'x@example.com',
      mobile: '98200 00008',
    });
    const res = await b2.get(`/v1/learn/leaderboard?course=${ids.slug}`);
    expect(res.status).toBe(200);
    expect(res.body.top).toHaveLength(1);
    expect(res.body.top[0]).toMatchObject({ rank: 1, points: 2, accuracy: 66.7, me: false });
    expect(res.body.me).toBeNull();
  });
});

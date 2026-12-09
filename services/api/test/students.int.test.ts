import type { ApiEnv } from '@codeforge/validation';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { API_ENV } from '../src/config/env.js';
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
let env: ApiEnv;

beforeAll(async () => {
  h = await createHarness();
  env = h.app.get<ApiEnv>(API_ENV);
  env.ADMIN_REQUIRE_TOTP = false;
});
afterAll(async () => {
  env.ADMIN_REQUIRE_TOTP = true;
  await h.close();
});

type Agent = ReturnType<typeof browser>;
const DAY = 86_400_000;

interface Ids {
  courseId: string;
  slug: string;
  s1: string;
  s2: string;
  quiz1: string;
  quiz2: string;
  /** quiz1's questions: [questionId, correctOptionId, a wrong optionId] */
  q1: [string, string, string][];
}
let ids: Ids;

const pool = (sub: string) => ({
  create: {
    status: 'PUBLISHED' as const,
    questions: {
      create: Array.from({ length: 6 }, (_, q) => ({
        position: q + 1,
        prompt: `${sub} question ${q + 1}`,
        explanation: 'x',
        options: {
          create: Array.from({ length: 4 }, (_, o) => ({
            position: o + 1,
            text: `${sub} q${q + 1} option ${o + 1}`,
            isCorrect: o === 0,
          })),
        },
      })),
    },
  },
});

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
        create: {
          position: 1,
          title: 'JavaScript essentials',
          status: 'PUBLISHED',
          subChapters: {
            create: [
              { position: 1, title: 'Closures', status: 'PUBLISHED', quiz: pool('1.1') },
              { position: 2, title: 'Promises', status: 'PUBLISHED', quiz: pool('1.2') },
            ],
          },
        },
      },
    },
    include: {
      chapters: {
        include: {
          subChapters: {
            include: { quiz: { include: { questions: { include: { options: true } } } } },
          },
        },
      },
    },
  });
  const subs = course.chapters[0]!.subChapters.sort((a, b) => a.position - b.position);
  ids = {
    courseId: course.id,
    slug: course.slug,
    s1: subs[0]!.id,
    s2: subs[1]!.id,
    quiz1: subs[0]!.quiz!.id,
    quiz2: subs[1]!.quiz!.id,
    q1: subs[0]!
      .quiz!.questions.sort((a, b) => a.position - b.position)
      .map((q) => {
        const opts = q.options.sort((a, b) => a.position - b.position);
        return [q.id, opts[0]!.id, opts[1]!.id];
      }),
  };
}

let seq = 0;
/** Registers a student through the API (so they have a real session). */
async function student(overrides: Partial<typeof STUDENT> = {}): Promise<{ b: Agent; id: string }> {
  seq += 1;
  const b = browser(h);
  const email = overrides.email ?? `student${seq}@example.com`;
  const res = await b.post('/v1/auth/register', {
    ...STUDENT,
    email,
    mobile: `98200 1${String(seq).padStart(4, '0')}`,
    ...overrides,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const user = await h.prisma.user.findUniqueOrThrow({ where: { email: email.toLowerCase() } });
  return { b, id: user.id };
}

async function staff(permissions: string[], role = 'Support'): Promise<Agent> {
  const email = `${role.toLowerCase()}@codeforge.local`;
  await createAdmin(h, { email, password: 'Staff-Password-2026', role, permissions });
  const b = browser(h, ADMIN_ORIGIN);
  const res = await b.post('/v1/admin/auth/login', { email, password: 'Staff-Password-2026' });
  expect(res.status).toBe(200);
  return b;
}

const access = (
  userId: string,
  from: number,
  until: number,
  source: 'PAYMENT' | 'ADMIN_GRANT' = 'ADMIN_GRANT',
) =>
  h.prisma.entitlement.create({
    data: {
      userId,
      courseId: ids.courseId,
      source,
      validFrom: new Date(Date.now() + from),
      validUntil: new Date(Date.now() + until),
    },
  });

/** A finished attempt on quiz 1: `picks[i]` true means question i answered correctly. */
async function attempt(userId: string, picks: boolean[], attemptNumber = 1) {
  const correct = picks.filter(Boolean).length;
  return h.prisma.quizAttempt.create({
    data: {
      userId,
      quizId: ids.quiz1,
      attemptNumber,
      isFirstAttempt: attemptNumber === 1,
      correctCount: correct,
      passed: correct >= 2,
      completedAt: new Date(),
      answers: {
        create: picks.map((right, i) => {
          const [questionId, good, bad] = ids.q1[i]!;
          return {
            questionId,
            position: i + 1,
            optionOrder: [good, bad],
            selectedOptionId: right ? good : bad,
            isCorrect: right,
            answeredAt: new Date(),
          };
        }),
      },
    },
  });
}

let orderSeq = 0;
const order = (userId: string, totalPaise: number, paidAt = new Date()) =>
  h.prisma.order.create({
    data: {
      reference: `ORD-TEST-${++orderSeq}`,
      userId,
      courseId: ids.courseId,
      status: 'PAID',
      listPricePaise: totalPaise,
      priceIncludesGst: true,
      taxablePaise: Math.round(totalPaise / 1.18),
      gstRateBps: 1800,
      taxMode: 'INTRA_STATE',
      totalPaise,
      placeOfSupplyStateCode: '27',
      paidAt,
    },
  });

beforeEach(async () => {
  await resetState(h);
  await seed();
});

const READ = ['students.read'];
const WRITE = ['students.read', 'students.write'];

// ---------------------------------------------------------------------------

describe('student list and export', () => {
  it('filters by access, status and search, and exports what the filters show', async () => {
    const active = await student({ fullName: 'Aditi Rao', email: 'aditi.rao@example.com' });
    const expired = await student({ fullName: 'Rahul Mehta' });
    const none = await student({ fullName: 'Sneha Iyer' });
    await access(active.id, -DAY, 30 * DAY);
    await access(expired.id, -60 * DAY, -DAY);
    await h.prisma.user.update({ where: { id: none.id }, data: { status: 'BLOCKED' } });
    const admin = await staff(READ);

    const names = async (query: string) =>
      ((await admin.get(`/v1/admin/students?${query}`)).body.students as { fullName: string }[])
        .map((s) => s.fullName)
        .sort();
    expect(await names('')).toEqual(['Aditi Rao', 'Rahul Mehta', 'Sneha Iyer']);
    expect(await names('access=active')).toEqual(['Aditi Rao']);
    expect(await names(`access=expired&courseId=${ids.courseId}`)).toEqual(['Rahul Mehta']);
    expect(await names('access=none')).toEqual(['Sneha Iyer']);
    expect(await names('status=BLOCKED')).toEqual(['Sneha Iyer']);
    expect(await names('q=ADITI')).toEqual(['Aditi Rao']);
    expect(await names('q=82001')).toHaveLength(3); // mobile digits
    expect((await admin.get('/v1/admin/students?access=lapsed')).status).toBe(400);

    const row = (await admin.get('/v1/admin/students?access=active')).body.students[0];
    expect(row).toMatchObject({ access: 'active', courses: ['Full-Stack Web Development — Foundation'] });

    // A name that a spreadsheet would run as a formula is neutralised.
    await h.prisma.user.update({
      where: { id: expired.id },
      data: { fullName: '=HYPERLINK("x")' },
    });
    const csv = await admin.get('/v1/admin/students/export?status=ACTIVE');
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/^text\/csv/);
    expect(csv.text).toContain('aditi.rao@example.com');
    expect(csv.text).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv.text).not.toContain('Sneha Iyer');
    expect(await h.prisma.auditLog.count({ where: { action: 'students.export' } })).toBe(1);
  });

  it('needs students.read; actions need students.write', async () => {
    const s = await student();
    const nobody = await staff(['payments.read'], 'Accounts');
    expect((await nobody.get('/v1/admin/students')).status).toBe(403);
    const viewer = await staff(READ, 'Viewer');
    expect((await viewer.get(`/v1/admin/students/${s.id}`)).status).toBe(200);
    expect((await viewer.post(`/v1/admin/students/${s.id}/sign-out`)).status).toBe(403);
    expect(
      (await viewer.post(`/v1/admin/students/${s.id}/block`, { reason: 'Testing permissions.' }))
        .status,
    ).toBe(403);
  });
});

describe('student profile (360°)', () => {
  it('shows details, access, payments, progress, every quiz answer and activity', async () => {
    const s = await student({ fullName: 'Aditi Rao', email: 'aditi.rao@example.com' });
    await access(s.id, -DAY, 30 * DAY, 'PAYMENT');
    await order(s.id, 1_499_900);
    await attempt(s.id, [true, false, true]);
    await h.prisma.lessonProgress.create({
      data: {
        userId: s.id,
        subChapterId: ids.s1,
        videoCompletedAt: new Date(),
        quizPassedAt: new Date(),
        completedAt: new Date(),
        watchedSeconds: 600,
      },
    });
    await h.prisma.watchSession.create({
      data: { userId: s.id, subChapterId: ids.s1, secondsWatched: 660 },
    });
    const admin = await staff(READ);

    const profile = (await admin.get(`/v1/admin/students/${s.id}`)).body;
    expect(profile.student).toMatchObject({
      fullName: 'Aditi Rao',
      status: 'ACTIVE',
      emailVerified: false,
    });
    expect(profile.summary).toMatchObject({
      watchMinutes: 11,
      completedSubChapters: 1,
      quizAttempts: 1,
      passRate: 100,
      firstAttemptPoints: 2,
      firstAttemptAccuracy: 66.7,
    });
    expect(profile.entitlements[0]).toMatchObject({ source: 'PAYMENT', active: true });
    expect(profile.orders[0]).toMatchObject({
      status: 'PAID',
      totalPaise: 1_499_900,
      refundedPaise: 0,
    });
    expect(JSON.stringify(profile)).not.toContain('passwordHash');

    const progress = (await admin.get(`/v1/admin/students/${s.id}/progress`)).body.courses[0];
    expect(
      progress.subChapters.map((x: { label: string; state: string }) => [x.label, x.state]),
    ).toEqual([
      ['1.1', 'completed'],
      ['1.2', 'open'],
    ]);
    expect(progress.subChapters[0]).toMatchObject({
      watchMinutes: 11,
      attempts: 1,
      firstAttemptScore: 2,
    });

    const quiz = (await admin.get(`/v1/admin/students/${s.id}/quiz-attempts`)).body.attempts[0];
    expect(quiz).toMatchObject({
      label: '1.1',
      correctCount: 2,
      passed: true,
      isFirstAttempt: true,
    });
    expect(quiz.answers[1]).toMatchObject({
      prompt: '1.1 question 2',
      selected: '1.1 q2 option 2',
      correct: '1.1 q2 option 1',
      isCorrect: false,
    });
    const csv = await admin.get(`/v1/admin/students/${s.id}/quiz-attempts.csv`);
    expect(csv.text).toContain('1.1 question 2,1.1 q2 option 2,1.1 q2 option 1,No');

    const activity = (await admin.get(`/v1/admin/students/${s.id}/activity`)).body;
    expect(activity.sessions.filter((x: { active: boolean }) => x.active)).toHaveLength(1);
    expect(activity.playback[0]).toMatchObject({ label: '1.1', minutes: 11 });
    expect(
      (await admin.get('/v1/admin/students/00000000-0000-7000-8000-000000000000')).status,
    ).toBe(404);
  });
});

describe('student actions', () => {
  it('grants, extends and revokes access, and the student feels each change', async () => {
    const s = await student();
    const admin = await staff(WRITE);
    const content = () => s.b.get(`/v1/learn/sub-chapters/${ids.s1}`);
    expect((await content()).status).toBe(403);

    const past = await admin.post(`/v1/admin/students/${s.id}/entitlements`, {
      courseId: ids.courseId,
      validUntil: '2020-01-01',
    });
    expect(past.status).toBe(400);
    expect(past.body.fieldErrors.validUntil).toBeDefined();

    const until = new Date(Date.now() + 90 * DAY).toISOString().slice(0, 10);
    const granted = await admin.post(`/v1/admin/students/${s.id}/entitlements`, {
      courseId: ids.courseId,
      validUntil: until,
      note: 'Faculty guest',
    });
    expect(granted.status, JSON.stringify(granted.body)).toBe(201);
    expect(granted.body.source).toBe('ADMIN_GRANT');
    expect((await content()).status).toBe(200);

    const later = new Date(Date.now() + 200 * DAY).toISOString().slice(0, 10);
    const extended = await admin.patch(
      `/v1/admin/students/${s.id}/entitlements/${granted.body.id}`,
      { validUntil: later },
    );
    expect(extended.status).toBe(200);
    expect(extended.body.validUntil).toBe(`${later}T18:29:59.000Z`);

    expect(
      (
        await admin.post(`/v1/admin/students/${s.id}/entitlements/${granted.body.id}/revoke`, {
          reason: 'x',
        })
      ).status,
    ).toBe(400);
    const revoked = await admin.post(
      `/v1/admin/students/${s.id}/entitlements/${granted.body.id}/revoke`,
      { reason: 'Granted in error.' },
    );
    expect(revoked.status).toBe(200);
    expect((await content()).status).toBe(403);
    expect(
      (
        await admin.patch(`/v1/admin/students/${s.id}/entitlements/${granted.body.id}`, {
          validUntil: later,
        })
      ).status,
    ).toBe(409);

    const actions = (
      await h.prisma.auditLog.findMany({ where: { action: { startsWith: 'student.access.' } } })
    )
      .map((a) => a.action)
      .sort();
    expect(actions).toEqual([
      'student.access.change',
      'student.access.grant',
      'student.access.revoke',
    ]);
  });

  it('blocks (signing out everywhere and refusing sign-in) and unblocks', async () => {
    const s = await student({ email: 'aditi.rao@example.com' });
    const admin = await staff(WRITE);
    expect((await s.b.get('/v1/auth/me')).status).toBe(200);

    const blocked = await admin.post(`/v1/admin/students/${s.id}/block`, {
      reason: 'Shared the account with colleagues.',
    });
    expect(blocked.body).toEqual({ signedOut: 1 });
    expect((await s.b.get('/v1/auth/me')).status).toBe(401);
    const login = await browser(h).post('/v1/auth/login', {
      email: 'aditi.rao@example.com',
      password: STUDENT.password,
    });
    expect(login.status).toBe(403);
    expect(login.body.code).toBe('account_blocked');
    expect(
      (await admin.post(`/v1/admin/students/${s.id}/block`, { reason: 'Second time round.' }))
        .status,
    ).toBe(409);

    expect((await admin.post(`/v1/admin/students/${s.id}/unblock`)).status).toBe(200);
    const again = await browser(h).post('/v1/auth/login', {
      email: 'aditi.rao@example.com',
      password: STUDENT.password,
    });
    expect(again.status).toBe(200);
    expect(
      await h.prisma.auditLog.count({
        where: { action: { in: ['student.block', 'student.unblock'] } },
      }),
    ).toBe(2);
  });

  it('signs a student out of every device', async () => {
    const s = await student();
    const admin = await staff(WRITE);
    expect((await admin.post(`/v1/admin/students/${s.id}/sign-out`)).body).toEqual({
      signedOut: 1,
    });
    expect((await s.b.get('/v1/auth/me')).status).toBe(401);
  });

  it('resets one sub-chapter: its record is cleared and the next sub-chapter locks again', async () => {
    const s = await student();
    await access(s.id, -DAY, 30 * DAY);
    await attempt(s.id, [true, true, true]);
    await h.prisma.lessonProgress.create({
      data: {
        userId: s.id,
        subChapterId: ids.s1,
        videoCompletedAt: new Date(),
        quizPassedAt: new Date(),
        completedAt: new Date(),
        watchedSeconds: 600,
      },
    });
    const admin = await staff(WRITE);
    const state = async () => {
      const outline = (await s.b.get(`/v1/learn/courses/${ids.slug}`)).body;
      return outline.chapters[0].subChapters.map((x: { state: string }) => x.state);
    };
    expect(await state()).toEqual(['completed', 'open']);

    expect((await admin.post(`/v1/admin/students/${s.id}/progress/${ids.s1}/reset`)).status).toBe(
      200,
    );
    expect(await state()).toEqual(['open', 'locked']);
    expect(await h.prisma.lessonProgress.count({ where: { userId: s.id } })).toBe(0);
    // Attempts stay as history: the leaderboard points do not change.
    expect(await h.prisma.quizAttempt.count({ where: { userId: s.id } })).toBe(1);
    expect((await admin.post(`/v1/admin/students/${s.id}/progress/${ids.s1}/reset`)).status).toBe(
      409,
    );
    const log = await h.prisma.auditLog.findFirstOrThrow({
      where: { action: 'student.progress.reset' },
    });
    expect(log.before).toMatchObject({ subChapterId: ids.s1, watchedSeconds: 600 });
  });

  it('corrects the name and says how many certificates need reissuing', async () => {
    const s = await student({ fullName: 'Aditi Rao' });
    await h.prisma.certificate.create({
      data: {
        userId: s.id,
        courseId: ids.courseId,
        certificateNumber: 'CFA-2026-000001',
        verificationId: 'abcdefghijklmnop',
        nameOnCertificate: 'Aditi Rao',
        completedAt: new Date(),
      },
    });
    const admin = await staff(WRITE);
    const res = await admin.patch(`/v1/admin/students/${s.id}/name`, {
      fullName: 'Aditi  R.  Rao',
    });
    expect(res.body).toEqual({
      before: 'Aditi Rao',
      after: 'Aditi R. Rao',
      certificatesToReissue: 1,
    });
    expect(
      (await admin.patch(`/v1/admin/students/${s.id}/name`, { fullName: '<script>' })).status,
    ).toBe(400);
  });
});

describe('dashboard (SPEC §3)', () => {
  it('counts revenue, subscribers, registrations and completion for real students only', async () => {
    const a = await student({ fullName: 'Aditi Rao' });
    const b = await student({ fullName: 'Rahul Mehta' });
    const t = await student({ fullName: 'Test Account' });
    await h.prisma.user.update({ where: { id: t.id }, data: { isTest: true } });
    for (const u of [a, b, t]) await access(u.id, -DAY, 30 * DAY, 'PAYMENT');
    await order(a.id, 1_499_900);
    const refunded = await order(b.id, 1_000_000);
    await order(t.id, 5_000_000); // test account: ignored
    await h.prisma.refund.create({
      data: {
        orderId: refunded.id,
        amountPaise: 250_000,
        reason: 'Part refund',
        status: 'PROCESSED',
        processedAt: new Date(),
      },
    });
    // Aditi completes both required sub-chapters; Rahul only one.
    for (const [user, subs] of [
      [a.id, [ids.s1, ids.s2]],
      [b.id, [ids.s1]],
    ] as const) {
      for (const sub of subs) {
        await h.prisma.lessonProgress.create({
          data: { userId: user, subChapterId: sub, completedAt: new Date() },
        });
      }
    }
    await h.prisma.watchSession.create({
      data: { userId: a.id, subChapterId: ids.s1, secondsWatched: 60 },
    });

    const nobody = await staff(READ, 'Viewer');
    expect((await nobody.get('/v1/admin/analytics/dashboard')).status).toBe(403);
    const admin = await staff(['analytics.read'], 'Analyst');
    const res = await admin.get('/v1/admin/analytics/dashboard?days=7');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const d = res.body;
    expect(d.revenue.today).toEqual({
      orders: 2,
      receivedPaise: 2_499_900,
      refundedPaise: 250_000,
      netPaise: 2_249_900,
    });
    expect(d.revenue.month.receivedPaise).toBeGreaterThanOrEqual(2_499_900);
    expect(d.activeSubscribers).toBe(2);
    expect(d.registrations.today).toBe(2);
    expect(d.completion).toEqual([
      {
        courseId: ids.courseId,
        title: 'Full-Stack Web Development — Foundation',
        students: 2,
        completed: 1,
        ratePercent: 50,
      },
    ]);
    expect(d.series.revenue).toHaveLength(7);
    expect(d.series.revenue.at(-1).value).toBe(2_499_900);
    expect(d.series.registrations.at(-1).value).toBe(2);
    expect(d.series.learners.at(-1).value).toBe(1);
    expect((await admin.get('/v1/admin/analytics/dashboard?days=12')).status).toBe(400);

    const csv = await admin.get('/v1/admin/analytics/dashboard.csv?days=7');
    expect(csv.text.trim().split('\r\n')).toHaveLength(8);
    expect(csv.text).toContain(',24999.00,2500.00,2,1');
  });
});

describe('quiz analytics (SPEC §3)', () => {
  it('reports pass rates per sub-chapter and ranks the hardest questions by wrong %', async () => {
    const students = await Promise.all(Array.from({ length: 5 }, () => student()));
    // Question 1 is answered wrongly by 4 of 5, question 2 by 1 of 5, question 3 by none.
    for (const [i, s] of students.entries()) await attempt(s.id, [i === 0, i !== 1, true]);
    // A retake adds evidence too.
    await attempt(students[1]!.id, [true, true, true], 2);
    // Test accounts are ignored.
    const t = await student();
    await h.prisma.user.update({ where: { id: t.id }, data: { isTest: true } });
    await attempt(t.id, [false, false, false]);

    const admin = await staff(['analytics.read'], 'Analyst');
    const res = await admin.get(`/v1/admin/analytics/quizzes?courseId=${ids.courseId}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const s1 = res.body.subChapters.find((x: { label: string }) => x.label === '1.1');
    expect(s1).toMatchObject({ students: 5, attempts: 6, attemptsPerStudent: 1.2 });
    // First attempts: 2 of 3 right for 4 students, 1 of 3 for student 1 → 4 of 5 passed.
    expect(s1.firstAttemptPassRate).toBe(80);
    expect(res.body.subChapters.find((x: { label: string }) => x.label === '1.2')).toMatchObject({
      attempts: 0,
      passRate: null,
    });

    const hardest = res.body.hardest as {
      prompt: string;
      wrongPercent: number;
      answered: number;
      commonWrongOption: { text: string; count: number };
    }[];
    expect(hardest.map((q) => [q.prompt, q.answered, q.wrongPercent])).toEqual([
      ['1.1 question 1', 6, 66.7],
      ['1.1 question 2', 6, 16.7],
      ['1.1 question 3', 6, 0],
    ]);
    expect(hardest[0]!.commonWrongOption).toEqual({ text: '1.1 q1 option 2', count: 4 });

    // With a higher minimum the thinly answered questions drop out.
    expect((await admin.get(`/v1/admin/analytics/quizzes?minAnswers=10`)).body.hardest).toEqual([]);

    const csv = await admin.get(
      `/v1/admin/analytics/quizzes/questions.csv?courseId=${ids.courseId}`,
    );
    const lines = csv.text.trim().split('\r\n');
    expect(lines).toHaveLength(13); // header + 12 questions
    expect(lines[1]).toContain('1.1 question 1');
    expect(lines[1]).toContain('66.7');
    const subs = await admin.get(
      `/v1/admin/analytics/quizzes/sub-chapters.csv?courseId=${ids.courseId}`,
    );
    expect(subs.text).toContain('1.1,Closures,Yes,5,6');
  });
});

describe('CSV exports throughout ADMIN', () => {
  it('every list can be downloaded as CSV, behind its own permission', async () => {
    const s = await student({ fullName: 'Aditi Rao', email: 'aditi.rao@example.com' });
    await attempt(s.id, [true, true, false]);
    const admin = await staff([
      'students.read',
      'enquiries.read',
      'coupons.read',
      'audit.read',
      'analytics.read',
    ]);
    const exports: [string, string][] = [
      ['/v1/admin/students/export', 'Name,Email'],
      ['/v1/admin/certificates/export', 'Number,Name on certificate'],
      ['/v1/admin/referrals/export', 'Code,Referrer'],
      [`/v1/admin/leaderboard/export?courseId=${ids.courseId}`, 'Course,Period,Rank'],
      ['/v1/admin/enquiries/export', 'Reference,Received (IST)'],
      ['/v1/admin/coupons/redemptions.csv', 'Coupon,Used (IST)'],
      ['/v1/admin/audit/export', 'When (IST),Staff'],
      ['/v1/admin/analytics/dashboard.csv', 'Date (IST)'],
      ['/v1/admin/analytics/quizzes/sub-chapters.csv', 'Course,Sub-chapter'],
    ];
    for (const [path, header] of exports) {
      const res = await admin.get(path);
      expect(res.status, path).toBe(200);
      expect(res.headers['content-type'], path).toMatch(/^text\/csv/);
      expect(res.headers['content-disposition'], path).toMatch(/^attachment; filename=".+\.csv"$/);
      // A byte-order mark first, so spreadsheets read ₹ and Indian names correctly.
      expect(res.text.charCodeAt(0), path).toBe(0xfeff);
      expect(res.text.slice(1).startsWith(header), path).toBe(true);
    }
    const board = await admin.get(`/v1/admin/leaderboard/export?courseId=${ids.courseId}`);
    expect(board.text).toContain('Aditi R.,Aditi Rao,aditi.rao@example.com,2,3,66.7');

    const viewer = await staff(['students.read'], 'Viewer');
    for (const path of [
      '/v1/admin/audit/export',
      '/v1/admin/enquiries/export',
      '/v1/admin/coupons/redemptions.csv',
    ]) {
      expect((await viewer.get(path)).status, path).toBe(403);
    }
  });
});

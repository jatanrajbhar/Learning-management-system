import type { ApiEnv } from '@codeforge/validation';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { API_ENV } from '../src/config/env.js';
import { PrivacyService } from '../src/privacy/privacy.service.js';
import { studyStreak } from '../src/student/student-account.controller.js';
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
let seq = 0;

type Agent = ReturnType<typeof browser>;

beforeAll(async () => {
  h = await createHarness();
  env = h.app.get<ApiEnv>(API_ENV);
  env.ADMIN_REQUIRE_TOTP = false;
});
afterAll(async () => {
  env.ADMIN_REQUIRE_TOTP = true;
  await h.close();
});
beforeEach(async () => {
  await resetState(h);
});

async function student(): Promise<{ b: Agent; id: string }> {
  seq += 1;
  const b = browser(h);
  const email = `student${seq}@example.com`;
  const res = await b.post('/v1/auth/register', {
    ...STUDENT,
    email,
    mobile: `98200 3${String(seq).padStart(4, '0')}`,
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  const user = await h.prisma.user.findUniqueOrThrow({ where: { email } });
  return { b, id: user.id };
}

async function staff(permissions: string[], role: string): Promise<Agent> {
  const email = `${role.toLowerCase().replace(/\s+/g, '.')}@codeforge.local`;
  await createAdmin(h, { email, password: 'Staff-Password-2026', role, permissions });
  const b = browser(h, ADMIN_ORIGIN);
  const res = await b.post('/v1/admin/auth/login', { email, password: 'Staff-Password-2026' });
  expect(res.status).toBe(200);
  return b;
}

/** A published course with one lecture; returns the ids. */
async function lecture() {
  const course = await h.prisma.course.create({
    data: {
      slug: `full-stack-${Date.now()}`,
      title: 'Full-Stack Web Development',
      description: 'x',
      status: 'PUBLISHED',
      pricePaise: 99_900,
      validityDays: 365,
      chapters: {
        create: {
          position: 1,
          title: 'JavaScript essentials',
          status: 'PUBLISHED',
          subChapters: { create: { position: 1, title: 'Closures', status: 'PUBLISHED' } },
        },
      },
    },
    include: { chapters: { include: { subChapters: true } } },
  });
  return { courseId: course.id, subId: course.chapters[0]!.subChapters[0]!.id };
}

async function enrol(userId: string, courseId: string, validUntil = new Date(Date.now() + 86_400_000)) {
  await h.prisma.entitlement.create({
    data: { userId, courseId, source: 'ADMIN_GRANT', validFrom: new Date(Date.now() - 1000), validUntil },
  });
}

describe('Student profile', () => {
  it('updates name, mobile, state and profession', async () => {
    const { b } = await student();
    const res = await b.patch('/v1/learn/account', {
      fullName: 'Priya  Nair',
      mobile: '98765 43210',
      stateCode: '29',
      profession: 'DESIGNER',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({
      fullName: 'Priya Nair',
      mobile: '+919876543210',
      stateCode: '29',
      profession: 'DESIGNER',
    });
    const me = await b.get('/v1/auth/me');
    expect(me.body.user).toMatchObject({ fullName: 'Priya Nair', nameLocked: false });
  });

  it('refuses a name change once the name is locked, but still saves the other details', async () => {
    const { b, id } = await student();
    await h.prisma.user.update({ where: { id }, data: { nameLockedAt: new Date() } });
    const me = await b.get('/v1/auth/me');
    const current = me.body.user;
    expect(current.nameLocked).toBe(true);

    const renamed = await b.patch('/v1/learn/account', {
      fullName: 'Someone Else',
      mobile: '9876543210',
      stateCode: '27',
      profession: 'OTHER',
    });
    expect(renamed.status).toBe(400);
    expect(renamed.body.code).toBe('name_locked');

    const sameName = await b.patch('/v1/learn/account', {
      fullName: current.fullName,
      mobile: '9876543210',
      stateCode: '27',
      profession: 'OTHER',
    });
    expect(sameName.status, JSON.stringify(sameName.body)).toBe(200);
  });

  it('rejects an invalid mobile number with a field error', async () => {
    const { b } = await student();
    const res = await b.patch('/v1/learn/account', {
      fullName: 'Priya Nair',
      mobile: '12345',
      stateCode: '27',
      profession: 'OTHER',
    });
    expect(res.status).toBe(400);
  });
});

describe('Announcements', () => {
  it('lists announcements for all students and for the courses the student has', async () => {
    const { b, id } = await student();
    const a = await lecture();
    const other = await h.prisma.course.create({
      data: { slug: 'other', title: 'Other', description: 'x', status: 'PUBLISHED', pricePaise: 1, validityDays: 30 },
    });
    await enrol(id, a.courseId);
    const past = new Date(Date.now() - 3600_000);
    await h.prisma.announcement.createMany({
      data: [
        { title: 'For everyone', body: 'Hello all', publishedAt: past },
        { title: 'My course', body: 'Hello mine', publishedAt: past, courseId: a.courseId },
        { title: 'Other course', body: 'Not mine', publishedAt: past, courseId: other.id },
        { title: 'Not yet', body: 'Future', publishedAt: new Date(Date.now() + 3600_000) },
        { title: 'Expired', body: 'Old', publishedAt: past, expiresAt: new Date(Date.now() - 60_000) },
      ],
    });
    const res = await b.get('/v1/learn/announcements');
    expect(res.status).toBe(200);
    expect(res.body.announcements.map((x: { title: string }) => x.title).sort()).toEqual([
      'For everyone',
      'My course',
    ]);
  });
});

describe('Lecture notes', () => {
  it('creates, lists, edits and deletes a note, pinned to a moment in the video', async () => {
    const { b, id } = await student();
    const { courseId, subId } = await lecture();
    await enrol(id, courseId);

    const created = await b.post(`/v1/learn/sub-chapters/${subId}/notes`, { body: 'Closures keep their scope.', positionSec: 75 });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    await b.post(`/v1/learn/sub-chapters/${subId}/notes`, { body: 'A general note.' });

    const list = await b.get(`/v1/learn/notes?subChapterId=${subId}`);
    expect(list.body.notes.map((n: { body: string }) => n.body)).toEqual([
      'Closures keep their scope.',
      'A general note.',
    ]);
    expect(list.body.notes[0]).toMatchObject({ positionSec: 75, lecture: { label: '1.1', title: 'Closures' } });

    const edited = await b.patch(`/v1/learn/notes/${created.body.id}`, { body: 'Closures keep their lexical scope.' });
    expect(edited.status).toBe(200);
    const all = await b.get('/v1/learn/notes');
    expect(all.body.notes.some((n: { body: string }) => n.body === 'Closures keep their lexical scope.')).toBe(true);

    const del = await b.delete(`/v1/learn/notes/${created.body.id}`);
    expect(del.status).toBe(204);
    expect((await b.get('/v1/learn/notes')).body.notes).toHaveLength(1);
  });

  it('keeps notes private to their author', async () => {
    const a = await student();
    const other = await student();
    const { courseId, subId } = await lecture();
    await enrol(a.id, courseId);
    const note = await a.b.post(`/v1/learn/sub-chapters/${subId}/notes`, { body: 'Private thought.' });

    expect((await other.b.get('/v1/learn/notes')).body.notes).toHaveLength(0);
    expect((await other.b.patch(`/v1/learn/notes/${note.body.id}`, { body: 'Hijack' })).status).toBe(404);
    expect((await other.b.delete(`/v1/learn/notes/${note.body.id}`)).status).toBe(404);
    expect((await a.b.get('/v1/learn/notes')).body.notes[0].body).toBe('Private thought.');
  });

  it('does not let a student without access to the course take notes', async () => {
    const { b } = await student();
    const { subId } = await lecture();
    const res = await b.post(`/v1/learn/sub-chapters/${subId}/notes`, { body: 'Sneaky.' });
    expect(res.status).toBe(403);
  });

  it('rejects an empty note', async () => {
    const { b, id } = await student();
    const { courseId, subId } = await lecture();
    await enrol(id, courseId);
    expect((await b.post(`/v1/learn/sub-chapters/${subId}/notes`, { body: '   ' })).status).toBe(400);
  });
});

describe('Questions to the faculty', () => {
  const question = { subject: 'Why does my effect run twice?', body: 'I wrapped fetch in useEffect and see two requests in development.' };

  it('runs a full conversation: ask, staff reply, student follow-up, resolve', async () => {
    const { b, id } = await student();
    const { courseId, subId } = await lecture();
    await enrol(id, courseId);
    const faculty = await staff(['doubts.read', 'doubts.write'], 'Faculty');

    const asked = await b.post('/v1/learn/doubts', { ...question, subChapterId: subId });
    expect(asked.status, JSON.stringify(asked.body)).toBe(201);
    const doubtId = asked.body.id as string;

    // The faculty inbox shows it, oldest waiting first, with the lecture.
    const inbox = await faculty.get('/v1/admin/doubts?status=OPEN');
    expect(inbox.status).toBe(200);
    expect(inbox.body.doubts[0]).toMatchObject({ id: doubtId, status: 'OPEN', lecture: '1.1 Closures', course: 'Full-Stack Web Development' });
    expect(inbox.body.counts.OPEN).toBe(1);

    const answered = await faculty.post(`/v1/admin/doubts/${doubtId}/replies`, { body: 'React StrictMode mounts effects twice in development only.' });
    expect(answered.status, JSON.stringify(answered.body)).toBe(201);

    const thread = await b.get(`/v1/learn/doubts/${doubtId}`);
    expect(thread.body.status).toBe('ANSWERED');
    expect(thread.body.replies).toHaveLength(1);
    expect(thread.body.replies[0]).toMatchObject({ from: 'staff', staffName: 'Faculty User' });

    // A follow-up puts it back in the queue.
    expect((await b.post(`/v1/learn/doubts/${doubtId}/replies`, { body: 'Thanks, how do I confirm that?' })).status).toBe(201);
    expect((await b.get(`/v1/learn/doubts/${doubtId}`)).body.status).toBe('OPEN');
    expect((await faculty.get('/v1/admin/doubts?status=OPEN')).body.doubts).toHaveLength(1);

    expect((await b.post(`/v1/learn/doubts/${doubtId}/resolve`, {})).status).toBe(201);
    const list = await b.get('/v1/learn/doubts');
    expect(list.body.doubts[0].status).toBe('RESOLVED');
    expect((await faculty.get('/v1/admin/doubts?status=OPEN')).body.doubts).toHaveLength(0);
  });

  it('emails the student once per round of answers, with a link to the thread', async () => {
    const { b, id } = await student();
    const { courseId } = await lecture();
    await enrol(id, courseId);
    const { email } = await h.prisma.user.findUniqueOrThrow({ where: { id } });
    const faculty = await staff(['doubts.read', 'doubts.write'], 'Faculty');
    const doubtId = (await b.post('/v1/learn/doubts', question)).body.id as string;
    h.mail.clear();

    await faculty.post(`/v1/admin/doubts/${doubtId}/replies`, { body: 'StrictMode runs effects twice in development.' });
    await faculty.post(`/v1/admin/doubts/${doubtId}/replies`, { body: 'Production runs them once.' });
    const sent = h.mail.to(email);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toBe(`Faculty replied: ${question.subject}`);
    expect(sent[0]!.text).toContain(`/doubts/${doubtId}`);
    // The answer itself is read in the portal, not sent by email.
    expect(sent[0]!.text).not.toContain('StrictMode');

    // After the student follows up, the next answer is a new round.
    await b.post(`/v1/learn/doubts/${doubtId}/replies`, { body: 'How do I confirm that?' });
    await faculty.post(`/v1/admin/doubts/${doubtId}/replies`, { body: 'Build and run it with next start.' });
    expect(h.mail.to(email)).toHaveLength(2);
  });

  it('is only open to students who have a course', async () => {
    const { b } = await student();
    const res = await b.post('/v1/learn/doubts', question);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('not_enrolled');
  });

  it('refuses a question about a lecture whose course the student cannot access', async () => {
    const { b, id } = await student();
    const mine = await lecture();
    await enrol(id, mine.courseId);
    const other = await h.prisma.course.create({
      data: {
        slug: 'secret',
        title: 'Secret',
        description: 'x',
        status: 'PUBLISHED',
        pricePaise: 1,
        validityDays: 30,
        chapters: {
          create: { position: 1, title: 'C', status: 'PUBLISHED', subChapters: { create: { position: 1, title: 'S', status: 'PUBLISHED' } } },
        },
      },
      include: { chapters: { include: { subChapters: true } } },
    });
    const res = await b.post('/v1/learn/doubts', { ...question, subChapterId: other.chapters[0]!.subChapters[0]!.id });
    expect(res.status).toBe(403);
  });

  it("keeps one student's questions from another", async () => {
    const a = await student();
    const other = await student();
    const { courseId } = await lecture();
    await enrol(a.id, courseId);
    const asked = await a.b.post('/v1/learn/doubts', question);
    expect(other.b && (await other.b.get(`/v1/learn/doubts/${asked.body.id}`)).status).toBe(404);
    expect((await other.b.post(`/v1/learn/doubts/${asked.body.id}/replies`, { body: 'Snooping around.' })).status).toBe(404);
    expect((await other.b.get('/v1/learn/doubts')).body.doubts).toHaveLength(0);
  });

  it('limits how many questions a student can ask in an hour', async () => {
    const { b, id } = await student();
    const { courseId } = await lecture();
    await enrol(id, courseId);
    for (let i = 0; i < 5; i++) {
      expect((await b.post('/v1/learn/doubts', { ...question, subject: `Question number ${i + 1}` })).status).toBe(201);
    }
    const sixth = await b.post('/v1/learn/doubts', { ...question, subject: 'One question too many' });
    expect(sixth.status).toBe(429);
  });

  it('keeps the staff inbox behind its permissions', async () => {
    const { b, id } = await student();
    const { courseId } = await lecture();
    await enrol(id, courseId);
    const asked = await b.post('/v1/learn/doubts', question);

    const nobody = await staff(['students.read'], 'Viewer');
    expect((await nobody.get('/v1/admin/doubts')).status).toBe(403);

    const readOnly = await staff(['doubts.read'], 'Reader');
    expect((await readOnly.get('/v1/admin/doubts')).status).toBe(200);
    expect((await readOnly.post(`/v1/admin/doubts/${asked.body.id}/replies`, { body: 'Not allowed to answer.' })).status).toBe(403);

    // Students cannot reach the staff inbox either.
    expect((await b.get('/v1/admin/doubts')).status).toBeGreaterThanOrEqual(401);
  });

  it('lets staff close a question without replying, and reopen it', async () => {
    const { b, id } = await student();
    const { courseId } = await lecture();
    await enrol(id, courseId);
    const asked = await b.post('/v1/learn/doubts', question);
    const faculty = await staff(['doubts.read', 'doubts.write'], 'Faculty');
    expect((await faculty.patch(`/v1/admin/doubts/${asked.body.id}`, { status: 'RESOLVED' })).status).toBe(200);
    expect((await b.get(`/v1/learn/doubts/${asked.body.id}`)).body.status).toBe('RESOLVED');
    expect((await faculty.patch(`/v1/admin/doubts/${asked.body.id}`, { status: 'OPEN' })).status).toBe(200);
    expect((await b.get(`/v1/learn/doubts/${asked.body.id}`)).body.status).toBe('OPEN');
  });
});

describe('Data export', () => {
  it("includes the student's notes and questions, with the replies", async () => {
    const { b, id } = await student();
    const { courseId, subId } = await lecture();
    await enrol(id, courseId);
    const faculty = await staff(['doubts.read', 'doubts.write'], 'Faculty');
    await b.post(`/v1/learn/sub-chapters/${subId}/notes`, { body: 'Closures capture variables, not values.', positionSec: 95 });
    const doubtId = (await b.post('/v1/learn/doubts', { subject: 'Closures in loops', body: 'Why does var print 3 three times?', subChapterId: subId })).body.id as string;
    await faculty.post(`/v1/admin/doubts/${doubtId}/replies`, { body: 'var is function-scoped; use let.' });

    const data = await h.app.get(PrivacyService).exportData(id);
    expect(data.notes).toEqual([expect.objectContaining({ lecture: 'Closures', atSecond: 95, note: 'Closures capture variables, not values.' })]);
    expect(data.questions).toEqual([
      expect.objectContaining({
        subject: 'Closures in loops',
        lecture: 'Closures',
        status: 'ANSWERED',
        replies: [expect.objectContaining({ from: 'Faculty', message: 'var is function-scoped; use let.' })],
      }),
    ]);
  });
});

describe('Progress overview', () => {
  it('summarises courses and test history', async () => {
    const { b, id } = await student();
    const { courseId, subId } = await lecture();
    await enrol(id, courseId);
    const quiz = await h.prisma.quiz.create({ data: { subChapterId: subId } });
    const attempt = await h.prisma.quizAttempt.create({
      data: { userId: id, quizId: quiz.id, attemptNumber: 1, isFirstAttempt: true, correctCount: 2, passed: true, completedAt: new Date() },
    });
    const q = await h.prisma.question.create({ data: { quizId: quiz.id, position: 1, prompt: 'Q?', explanation: null } });
    await h.prisma.attemptAnswer.create({ data: { attemptId: attempt.id, questionId: q.id, position: 1, optionOrder: [] } });

    const res = await b.get('/v1/learn/progress');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.courses).toHaveLength(1);
    expect(res.body.courses[0]).toMatchObject({ title: 'Full-Stack Web Development', active: true });
    expect(res.body.stats).toMatchObject({ testsTaken: 1, testsPassed: 1 });
    expect(res.body.stats.streak.current).toBe(1);
    expect(res.body.attempts[0]).toMatchObject({ label: '1.1', title: 'Closures', attemptNumber: 1, correctCount: 2, passed: true });
  });

  it('is empty, not an error, for a brand-new student', async () => {
    const { b } = await student();
    const res = await b.get('/v1/learn/progress');
    expect(res.status).toBe(200);
    expect(res.body.courses).toEqual([]);
    expect(res.body.stats).toMatchObject({ testsTaken: 0, averagePercent: null });
  });
});

describe('studyStreak', () => {
  const days = (...n: number[]) => new Set(n);
  it('counts consecutive days ending today', () => {
    expect(studyStreak(days(8, 9, 10), 10)).toEqual({ current: 3, best: 3 });
  });
  it('keeps the streak alive if today has not been studied yet', () => {
    expect(studyStreak(days(8, 9), 10)).toEqual({ current: 2, best: 2 });
  });
  it('resets after a missed day, and remembers the best run', () => {
    expect(studyStreak(days(1, 2, 3, 4, 8), 10)).toEqual({ current: 0, best: 4 });
  });
  it('is zero with no activity', () => {
    expect(studyStreak(days(), 10)).toEqual({ current: 0, best: 0 });
  });
});

import { randomUUID } from 'node:crypto';
import type { ApiEnv } from '@codeforge/validation';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { API_ENV } from '../src/config/env.js';
import { ADMIN_ORIGIN, browser, createAdmin, createHarness, resetState, STUDENT, type Harness } from './harness.js';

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

/** Registers a student through the API, so they have a real session. */
async function student(): Promise<{ b: Agent; id: string }> {
  seq += 1;
  const b = browser(h);
  const email = `student${seq}@example.com`;
  const res = await b.post('/v1/auth/register', {
    ...STUDENT,
    email,
    mobile: `98200 2${String(seq).padStart(4, '0')}`,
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

async function course(title = 'Async JavaScript') {
  return h.prisma.course.create({
    data: {
      slug: `${title.toLowerCase().replace(/\s+/g, '-')}-${Date.now()}`,
      title,
      description: 'A test course.',
      pricePaise: 99_900,
      priceIncludesGst: true,
      validityDays: 365,
      status: 'PUBLISHED',
    },
  });
}

describe('Student feedback (LEARN → ADMIN)', () => {
  it('lets a signed-in student send general feedback, and shows it back to them', async () => {
    const { b } = await student();
    const create = await b.post('/v1/learn/feedback', {
      category: 'PLATFORM',
      rating: 4,
      message: 'The dashboard is clear, but the mobile menu is a little small to tap.',
    });
    expect(create.status, JSON.stringify(create.body)).toBe(201);

    const mine = await b.get('/v1/learn/feedback');
    expect(mine.status).toBe(200);
    expect(mine.body.feedback).toHaveLength(1);
    expect(mine.body.feedback[0]).toMatchObject({
      category: 'PLATFORM',
      rating: 4,
      status: 'NEW',
      adminNote: null,
      course: null,
    });
  });

  it('refuses feedback on a course the student has no access to', async () => {
    const c = await course();
    const { b } = await student();
    const res = await b.post('/v1/learn/feedback', {
      category: 'COURSE_CONTENT',
      courseId: c.id,
      rating: 2,
      message: 'I have not bought this course, but I am trying to leave feedback on it anyway.',
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('not_enrolled');
    expect(res.body.fieldErrors).toHaveProperty('courseId');
  });

  it('accepts course feedback once the student is entitled, and names the course', async () => {
    const c = await course('Full-Stack Web Development');
    const { b, id: userId } = await student();
    await h.prisma.entitlement.create({
      data: {
        userId,
        courseId: c.id,
        source: 'ADMIN_GRANT',
        validFrom: new Date(),
        validUntil: new Date(Date.now() + 86_400_000),
      },
    });
    const create = await b.post('/v1/learn/feedback', {
      category: 'TEACHING',
      courseId: c.id,
      rating: 5,
      message: 'The faculty explained closures very clearly, with worked examples.',
    });
    expect(create.status, JSON.stringify(create.body)).toBe(201);

    const mine = await b.get('/v1/learn/feedback');
    expect(mine.body.feedback[0].course).toMatchObject({ title: 'Full-Stack Web Development' });
  });

  it('keeps the inbox behind the feedback.read permission', async () => {
    const { b } = await student();
    await b.post('/v1/learn/feedback', {
      category: 'OTHER',
      rating: 3,
      message: 'Just checking that the admin inbox is permission-gated correctly here.',
    });

    const noAccess = await staff(['courses.read'], 'Faculty');
    expect((await noAccess.get('/v1/admin/feedback')).status).toBe(403);

    const support = await staff(['feedback.read', 'feedback.write'], 'Support');
    const list = await support.get('/v1/admin/feedback');
    expect(list.status).toBe(200);
    expect(list.body.total).toBe(1);
    expect(list.body.feedback[0]).toMatchObject({ category: 'OTHER', rating: 3, status: 'NEW' });
    expect(list.body.averageRating).toBe(3);
  });

  it('lets a permitted admin mark feedback reviewed, and the student sees the reply', async () => {
    const { b } = await student();
    await b.post('/v1/learn/feedback', {
      category: 'LIVE_CLASSES',
      rating: 5,
      message: 'The live class on React state was excellent; please schedule more like it.',
    });
    const support = await staff(['feedback.read', 'feedback.write'], 'Support');
    const { id } = (await support.get('/v1/admin/feedback')).body.feedback[0];

    const review = await support.patch(`/v1/admin/feedback/${id}`, {
      status: 'REVIEWED',
      adminNote: 'Thank you — we have scheduled two more sessions on React state.',
    });
    expect(review.status, JSON.stringify(review.body)).toBe(200);
    expect(review.body.status).toBe('REVIEWED');

    const mine = await b.get('/v1/learn/feedback');
    expect(mine.body.feedback[0]).toMatchObject({
      status: 'REVIEWED',
      adminNote: 'Thank you — we have scheduled two more sessions on React state.',
    });
  });
});

describe('Faculty workload (ADMIN)', () => {
  async function buildFacultyWithWorkload() {
    const c = await course('Workload Course');
    const chapter = await h.prisma.chapter.create({
      data: { courseId: c.id, position: 1, title: 'Chapter one', status: 'PUBLISHED' },
    });
    const video = (durationSec: number) =>
      h.prisma.videoAsset.create({
        data: {
          provider: 'DEV_LOCAL',
          externalId: `test/${randomUUID()}.mp4`,
          title: 'Lecture',
          durationSec,
          status: 'READY',
        },
      });

    // Two published lectures (10 and 15 minutes) and one draft lecture that must not count.
    await h.prisma.subChapter.create({
      data: {
        chapterId: chapter.id,
        position: 1,
        title: 'Published lecture one',
        status: 'PUBLISHED',
        videoAssetId: (await video(600)).id,
      },
    });
    await h.prisma.subChapter.create({
      data: {
        chapterId: chapter.id,
        position: 2,
        title: 'Published lecture two',
        status: 'PUBLISHED',
        videoAssetId: (await video(900)).id,
      },
    });
    await h.prisma.subChapter.create({
      data: {
        chapterId: chapter.id,
        position: 3,
        title: 'Draft lecture',
        status: 'DRAFT',
        videoAssetId: (await video(1200)).id,
      },
    });

    const host = await createAdmin(h, {
      email: `faculty-host-${Date.now()}@codeforge.local`,
      password: 'Staff-Password-2026',
      role: 'Faculty',
      permissions: ['courses.read', 'courses.write', 'faculty.write', 'live.host'],
    });
    const faculty = await h.prisma.facultyProfile.create({
      data: {
        adminUserId: host.id,
        slug: `host-${Date.now()}`,
        name: 'Faculty Member',
        designation: 'Senior Full-Stack Engineer',
        bio: 'A faculty member used only in the workload test.',
        published: true,
      },
    });
    await h.prisma.courseFaculty.create({ data: { courseId: c.id, facultyId: faculty.id } });

    const liveClass = (data: {
      status: 'SCHEDULED' | 'ENDED' | 'CANCELLED';
      actualStartAt?: Date;
      actualEndAt?: Date;
    }) =>
      h.prisma.liveClass.create({
        data: {
          courseId: c.id,
          hostAdminId: host.id,
          title: 'A live class',
          scheduledStartAt: new Date(),
          scheduledDurationMin: 60,
          roomName: `room-${randomUUID()}`,
          ...data,
        },
      });

    // An ended class that actually ran 45 minutes, a scheduled class (not started: counts its
    // scheduled duration), and a cancelled class that must be excluded entirely.
    const startedAt = new Date(Date.now() - 45 * 60_000);
    await liveClass({ status: 'ENDED', actualStartAt: startedAt, actualEndAt: new Date() });
    await liveClass({ status: 'SCHEDULED' });
    await liveClass({ status: 'CANCELLED' });

    return faculty;
  }

  it('shows each faculty member’s live hours and published lectures on the list', async () => {
    const faculty = await buildFacultyWithWorkload();
    const admin = await staff(['courses.read'], 'Super Admin Reader');
    const list = await admin.get('/v1/admin/faculty');
    expect(list.status).toBe(200);
    const row = list.body.faculty.find((f: { id: string }) => f.id === faculty.id);
    expect(row.workload).toEqual({
      liveClassesHosted: 2,
      liveMinutesHosted: 105,
      lecturesPublished: 2,
      recordedMinutesPublished: 25,
    });
  });

  it('gives the full breakdown of live classes and lectures for one faculty member', async () => {
    const faculty = await buildFacultyWithWorkload();
    const admin = await staff(['courses.read'], 'Super Admin Reader 2');
    const detail = await admin.get(`/v1/admin/faculty/${faculty.id}/workload`);
    expect(detail.status).toBe(200);
    expect(detail.body.liveClasses).toHaveLength(2);
    expect(detail.body.liveClasses.map((c: { minutes: number }) => c.minutes).sort()).toEqual([45, 60]);
    expect(detail.body.lectures).toHaveLength(2);
    expect(detail.body.lectures.map((l: { minutes: number }) => l.minutes).sort()).toEqual([10, 15]);
  });

  it('keeps faculty workload behind the courses.read permission', async () => {
    const faculty = await buildFacultyWithWorkload();
    const noAccess = await staff(['payments.read'], 'Payments Only');
    expect((await noAccess.get('/v1/admin/faculty')).status).toBe(403);
    expect((await noAccess.get(`/v1/admin/faculty/${faculty.id}/workload`)).status).toBe(403);
  });
});

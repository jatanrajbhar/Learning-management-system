import type { ApiEnv } from '@codeforge/validation';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { API_ENV } from '../src/config/env.js';
import { StorageService } from '../src/storage/storage.service.js';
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
  await h.app.get(StorageService).ensureBucket();
  env = h.app.get<ApiEnv>(API_ENV);
  env.ADMIN_REQUIRE_TOTP = false;
});
afterAll(async () => {
  env.ADMIN_REQUIRE_TOTP = true;
  await h.close();
});
beforeEach(() => resetState(h));

type Agent = ReturnType<typeof browser>;

async function student(): Promise<{ b: Agent; id: string }> {
  const b = browser(h);
  expect((await b.post('/v1/auth/register', STUDENT)).status).toBe(201);
  const user = await h.prisma.user.findUniqueOrThrow({ where: { email: STUDENT.email } });
  return { b, id: user.id };
}

async function staff(permissions = ['students.read', 'students.write']): Promise<Agent> {
  await createAdmin(h, {
    email: 'support@codeforge.local',
    password: 'Staff-Password-2026',
    role: 'Support',
    permissions,
  });
  const b = browser(h, ADMIN_ORIGIN);
  expect(
    (
      await b.post('/v1/admin/auth/login', {
        email: 'support@codeforge.local',
        password: 'Staff-Password-2026',
      })
    ).status,
  ).toBe(200);
  return b;
}

async function course() {
  return h.prisma.course.create({
    data: {
      slug: 'web-dev',
      title: 'Full-Stack Web Development — Foundation',
      description: 'x',
      status: 'PUBLISHED',
      pricePaise: 100,
      validityDays: 365,
    },
  });
}

describe('download my data (DPDP)', () => {
  it('is queued, prepared by staff, emailed, and downloadable by the student only', async () => {
    const s = await student();
    const created = await s.b.post('/v1/me/data-requests', { type: 'EXPORT' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.status).toBe('PENDING');
    // One open request of each kind.
    expect((await s.b.post('/v1/me/data-requests', { type: 'EXPORT' })).status).toBe(409);

    const admin = await staff();
    const queue = await admin.get('/v1/admin/data-requests');
    expect(queue.body.requests).toHaveLength(1);
    expect(queue.body.requests[0].user.email).toBe(STUDENT.email);

    h.mail.clear();
    expect((await admin.post(`/v1/admin/data-requests/${created.body.id}/complete`)).status).toBe(
      200,
    );
    const [mail] = h.mail.to(STUDENT.email);
    expect(mail!.subject).toMatch(/data .* is ready/i);
    expect(mail!.text).toContain('/account/privacy');

    const mine = (await s.b.get('/v1/me/data-requests')).body.requests[0];
    expect(mine).toMatchObject({ type: 'EXPORT', status: 'COMPLETED', canDownload: true });
    const file = await s.b.get(`/v1/me/data-requests/${created.body.id}/download`);
    expect(file.status).toBe(200);
    expect(file.headers['content-disposition']).toMatch(
      /^attachment; filename="codeforge-academy-data-/,
    );
    const data = JSON.parse(file.text) as Record<string, unknown> & { profile: { email: string } };
    expect(data.profile.email).toBe(STUDENT.email);
    expect(Object.keys(data)).toEqual(
      expect.arrayContaining([
        'consents',
        'access',
        'orders',
        'progress',
        'testAttempts',
        'certificates',
        'signIns',
      ]),
    );
    // Secrets never leave the database.
    expect(file.text).not.toMatch(/passwordHash|sessionHash|tokenHash|\$argon2/);

    // Another student cannot fetch it.
    const other = browser(h);
    await other.post('/v1/auth/register', {
      ...STUDENT,
      email: 'other@example.com',
      mobile: '98200 00009',
    });
    expect((await other.get(`/v1/me/data-requests/${created.body.id}/download`)).status).toBe(404);
    expect(await h.prisma.auditLog.count({ where: { action: 'data_request.export' } })).toBe(1);
  });

  it('can be cancelled before staff start, or rejected with a reason the student is told', async () => {
    const s = await student();
    const first = (await s.b.post('/v1/me/data-requests', { type: 'EXPORT' })).body;
    expect((await s.b.post(`/v1/me/data-requests/${first.id}/cancel`)).status).toBe(200);
    expect((await s.b.post(`/v1/me/data-requests/${first.id}/cancel`)).status).toBe(409);

    const second = (await s.b.post('/v1/me/data-requests', { type: 'EXPORT' })).body;
    const admin = await staff();
    expect(
      (await admin.post(`/v1/admin/data-requests/${second.id}/reject`, { reason: 'short' })).status,
    ).toBe(400);
    h.mail.clear();
    const res = await admin.post(`/v1/admin/data-requests/${second.id}/reject`, {
      reason: 'We could not confirm that this request came from you.',
    });
    expect(res.status).toBe(200);
    expect(h.mail.to(STUDENT.email)[0]!.text).toContain(
      'We could not confirm that this request came from you.',
    );
    const mine = (await s.b.get('/v1/me/data-requests')).body.requests;
    expect(mine[0]).toMatchObject({
      status: 'REJECTED',
      reason: 'We could not confirm that this request came from you.',
    });
    expect((await admin.post(`/v1/admin/data-requests/${second.id}/complete`)).status).toBe(409);
  });
});

describe('delete my account (DPDP)', () => {
  it('needs the password and the typed confirmation', async () => {
    const s = await student();
    const wrong = await s.b.post('/v1/me/data-requests', {
      type: 'DELETE',
      password: 'not-my-password',
      confirm: 'DELETE',
    });
    expect(wrong.status).toBe(400);
    expect(wrong.body.fieldErrors.password).toBeDefined();
    const unconfirmed = await s.b.post('/v1/me/data-requests', {
      type: 'DELETE',
      password: STUDENT.password,
      confirm: 'yes',
    });
    expect(unconfirmed.body.fieldErrors.confirm).toBe('Type DELETE to confirm.');
    expect(
      (
        await s.b.post('/v1/me/data-requests', {
          type: 'DELETE',
          password: STUDENT.password,
          confirm: 'delete',
        })
      ).status,
    ).toBe(201);
  });

  it('erases personal data, keeps invoices and verifiable certificates, and ends every session', async () => {
    const s = await student();
    const c = await course();
    const quiz = await h.prisma.subChapter.create({
      data: {
        position: 1,
        title: 'Closures',
        status: 'PUBLISHED',
        chapter: { create: { courseId: c.id, position: 1, title: 'JavaScript', status: 'PUBLISHED' } },
      },
    });
    await h.prisma.lessonProgress.create({
      data: { userId: s.id, subChapterId: quiz.id, completedAt: new Date() },
    });
    await h.prisma.entitlement.create({
      data: {
        userId: s.id,
        courseId: c.id,
        source: 'ADMIN_GRANT',
        validFrom: new Date(),
        validUntil: new Date(Date.now() + 86_400_000),
      },
    });
    const order = await h.prisma.order.create({
      data: {
        reference: 'CFA-ORD-TEST-1',
        userId: s.id,
        courseId: c.id,
        status: 'PAID',
        listPricePaise: 100,
        priceIncludesGst: true,
        taxablePaise: 85,
        gstRateBps: 1800,
        taxMode: 'INTRA_STATE',
        totalPaise: 100,
        placeOfSupplyStateCode: '27',
        paidAt: new Date(),
      },
    });
    const cert = await h.prisma.certificate.create({
      data: {
        userId: s.id,
        courseId: c.id,
        certificateNumber: 'CFA-2026-000001',
        verificationId: 'abcdefghijklmnop',
        nameOnCertificate: 'Aditi Rao',
        completedAt: new Date(),
      },
    });

    // What the student wrote goes with the account.
    await h.prisma.lessonNote.create({
      data: { userId: s.id, subChapterId: quiz.id, body: 'A note' },
    });
    await h.prisma.doubt.create({
      data: { userId: s.id, subject: 'A question', body: 'Details', replies: { create: { body: 'A reply' } } },
    });
    await h.prisma.feedback.create({
      data: { userId: s.id, category: 'COURSE_CONTENT', rating: 4, message: 'Good course' },
    });

    const req = (
      await s.b.post('/v1/me/data-requests', {
        type: 'DELETE',
        password: STUDENT.password,
        confirm: 'DELETE',
      })
    ).body;
    const viewer = await staff(['students.read']);
    expect((await viewer.post(`/v1/admin/data-requests/${req.id}/complete`)).status).toBe(403);
    await h.prisma.adminUser.deleteMany();
    await h.prisma.role.deleteMany();
    const admin = await staff();
    h.mail.clear();
    expect((await admin.post(`/v1/admin/data-requests/${req.id}/complete`)).status).toBe(200);

    const user = await h.prisma.user.findUniqueOrThrow({ where: { id: s.id } });
    expect(user).toMatchObject({
      status: 'DELETED',
      fullName: 'Deleted student',
      mobile: '',
      nickname: null,
      leaderboardExcluded: true,
    });
    expect(user.email).toBe(`deleted-${s.id}@deleted.invalid`);
    expect(user.deletedAt).not.toBeNull();
    expect(await h.prisma.lessonProgress.count({ where: { userId: s.id } })).toBe(0);
    expect(await h.prisma.userSession.count({ where: { userId: s.id } })).toBe(0);
    expect(await h.prisma.loginEvent.count({ where: { userId: s.id } })).toBe(0);
    expect(await h.prisma.lessonNote.count({ where: { userId: s.id } })).toBe(0);
    expect(await h.prisma.doubt.count({ where: { userId: s.id } })).toBe(0);
    expect(await h.prisma.doubtReply.count()).toBe(0);
    expect(await h.prisma.feedback.count({ where: { userId: s.id } })).toBe(0);
    expect(
      (await h.prisma.entitlement.findFirstOrThrow({ where: { userId: s.id } })).revokedAt,
    ).not.toBeNull();
    // Kept: the order (GST records) and the certificate, which still verifies.
    expect(await h.prisma.order.count({ where: { id: order.id } })).toBe(1);
    const verify = await browser(h).get(`/v1/public/certificates/${cert.verificationId}`);
    expect(verify.body).toMatchObject({ status: 'valid', holderName: 'Aditi Rao' });

    // Signed out, cannot sign in, and the old address may register afresh.
    expect((await s.b.get('/v1/auth/me')).status).toBe(401);
    const login = await browser(h).post('/v1/auth/login', {
      email: STUDENT.email,
      password: STUDENT.password,
    });
    expect(login.status).toBe(401);
    const [mail] = h.mail.to(STUDENT.email);
    expect(mail!.subject).toBe('Your Webwright Academy account has been deleted');
    expect(mail!.text).toContain('certificate remains verifiable');
    expect((await browser(h).post('/v1/auth/register', STUDENT)).status).toBe(201);
    expect(
      await h.prisma.auditLog.count({ where: { action: 'data_request.delete_account' } }),
    ).toBe(1);
  });
});

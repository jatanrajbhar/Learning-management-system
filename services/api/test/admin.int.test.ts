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
  type Harness,
} from './harness.js';

let h: Harness;
let env: ApiEnv;

beforeAll(async () => {
  h = await createHarness();
  await h.app.get(StorageService).ensureBucket();
  env = h.app.get<ApiEnv>(API_ENV);
  // Two-factor is covered by admin-auth.int.test.ts; here staff sign in with a password only.
  env.ADMIN_REQUIRE_TOTP = false;
});
afterAll(async () => {
  env.ADMIN_REQUIRE_TOTP = true;
  await h.close();
});
beforeEach(async () => {
  await resetState(h);
});

const PASSWORD = 'Staff-Password-2026';
type Agent = ReturnType<typeof browser>;

async function signIn(
  role: string,
  permissions: string[],
  email = `${role.toLowerCase().replace(/\s+/g, '.')}@codeforge.local`,
): Promise<Agent> {
  await createAdmin(h, { email, password: PASSWORD, role, permissions });
  const b = browser(h, ADMIN_ORIGIN);
  const res = await b.post('/v1/admin/auth/login', { email, password: PASSWORD });
  expect(res.status).toBe(200);
  return b;
}
const superAdmin = () => signIn('Super Admin', ['*']);

const COURSE = {
  title: 'Full-Stack Web Development — Foundation',
  slug: 'full-stack-web-development',
  subtitle: 'JavaScript and React fundamentals',
  description: 'A structured course on full-stack web development.',
  priceRupees: '14,999',
  priceIncludesGst: true,
  validityDays: 365,
};

const question = (n: number, correct = 0) => ({
  prompt: `Question number ${n}: which section is the charging section?`,
  explanation: 'Closures keep their scope alive.',
  options: ['Closures', 'Promises', 'Generators', 'Proxies'].map((text, i) => ({
    text,
    isCorrect: i === correct,
  })),
});
const sixQuestions = () => Array.from({ length: 6 }, (_, i) => question(i + 1));

async function buildCourse(b: Agent) {
  const course = (await b.post('/v1/admin/courses', COURSE)).body;
  const chapter = (
    await b.post(`/v1/admin/courses/${course.id}/chapters`, { title: 'JavaScript essentials' })
  ).body;
  const sub = (
    await b.post(`/v1/admin/chapters/${chapter.id}/sub-chapters`, { title: 'The charging section' })
  ).body;
  return { course, chapter, sub };
}

describe('access control', () => {
  it('refuses staff whose role lacks the permission, and allows those whose role has it', async () => {
    const support = await signIn('Support', ['enquiries.read', 'enquiries.write']);
    expect((await support.get('/v1/admin/courses')).status).toBe(403);
    expect((await support.post('/v1/admin/courses', COURSE)).status).toBe(403);

    const faculty = await signIn('Faculty', ['courses.read', 'courses.write', 'quizzes.write']);
    expect((await faculty.post('/v1/admin/courses', COURSE)).status).toBe(201);
    expect((await faculty.get('/v1/admin/settings')).status).toBe(403);
  });

  it('refuses every admin route without a staff session', async () => {
    expect((await browser(h, ADMIN_ORIGIN).get('/v1/admin/courses')).status).toBe(401);
  });
});

describe('course builder', () => {
  it('creates a course with the price stored in paise, and rejects a duplicate web address', async () => {
    const b = await superAdmin();
    const res = await b.post('/v1/admin/courses', COURSE);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ pricePaise: 1_499_900, status: 'DRAFT' });
    const dup = await b.post('/v1/admin/courses', COURSE);
    expect(dup.status).toBe(409);
    expect(dup.body.fieldErrors.slug).toBeDefined();
  });

  it('only publishes a required sub-chapter once it has a video and a published six-question quiz', async () => {
    const b = await superAdmin();
    const { course, chapter, sub } = await buildCourse(b);
    const publish = () =>
      b.patch(`/v1/admin/sub-chapters/${sub.id}`, {
        title: 'The charging section',
        isRequired: true,
        status: 'PUBLISHED',
      });

    const early = await publish();
    expect(early.status).toBe(400);
    expect(early.body.message).toContain('Link a video.');

    // Link a video (local provider: running time typed in).
    const video = await b.put(`/v1/admin/sub-chapters/${sub.id}/video`, {
      provider: 'DEV_LOCAL',
      externalId: 'dev/videos/1-1.mp4',
      durationMinutes: 21,
    });
    expect(video.status).toBe(200);
    expect(video.body).toMatchObject({ durationSec: 1260, status: 'READY' });

    // Five questions save as a draft but cannot be published.
    expect(
      (
        await b.put(`/v1/admin/sub-chapters/${sub.id}/quiz`, {
          questions: sixQuestions().slice(0, 5),
        })
      ).status,
    ).toBe(200);
    const tooFew = await b.post(`/v1/admin/sub-chapters/${sub.id}/quiz/status`, {
      status: 'PUBLISHED',
    });
    expect(tooFew.status).toBe(400);
    expect(tooFew.body.code).toBe('quiz_incomplete');

    expect(
      (await b.put(`/v1/admin/sub-chapters/${sub.id}/quiz`, { questions: sixQuestions() })).status,
    ).toBe(200);
    expect(
      (await b.post(`/v1/admin/sub-chapters/${sub.id}/quiz/status`, { status: 'PUBLISHED' }))
        .status,
    ).toBe(200);
    expect((await publish()).status).toBe(200);

    // Course needs a published chapter first.
    expect(
      (await b.post(`/v1/admin/courses/${course.id}/status`, { status: 'PUBLISHED' })).status,
    ).toBe(400);
    expect(
      (
        await b.patch(`/v1/admin/chapters/${chapter.id}`, {
          title: chapter.title,
          status: 'PUBLISHED',
        })
      ).status,
    ).toBe(200);
    expect(
      (await b.post(`/v1/admin/courses/${course.id}/status`, { status: 'PUBLISHED' })).status,
    ).toBe(200);

    // The public site now lists it.
    const pub = await browser(h, 'http://localhost:3000').get('/v1/public/courses');
    expect(pub.body.courses.map((c: { slug: string }) => c.slug)).toEqual([
      'full-stack-web-development',
    ]);

    // Every change is in the audit log.
    const actions = (await h.prisma.auditLog.findMany({ orderBy: { createdAt: 'asc' } })).map(
      (a) => a.action,
    );
    expect(actions).toEqual(
      expect.arrayContaining([
        'course.create',
        'chapter.create',
        'sub_chapter.create',
        'video.link',
        'quiz.save',
        'quiz.published',
        'course.published',
      ]),
    );
  });

  it('rejects a malformed quiz question', async () => {
    const b = await superAdmin();
    const { sub } = await buildCourse(b);
    const twoCorrect = {
      ...question(1),
      options: question(1).options.map((o) => ({ ...o, isCorrect: true })),
    };
    const res = await b.put(`/v1/admin/sub-chapters/${sub.id}/quiz`, { questions: [twoCorrect] });
    expect(res.status).toBe(400);
    expect(res.body.fieldErrors['questions.0.options']).toBe('Mark exactly one option as correct.');
  });

  it('keeps a published quiz at six questions', async () => {
    const b = await superAdmin();
    const { sub } = await buildCourse(b);
    await b.put(`/v1/admin/sub-chapters/${sub.id}/quiz`, { questions: sixQuestions() });
    await b.post(`/v1/admin/sub-chapters/${sub.id}/quiz/status`, { status: 'PUBLISHED' });
    const res = await b.put(`/v1/admin/sub-chapters/${sub.id}/quiz`, {
      questions: sixQuestions().slice(0, 5),
    });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('quiz_published');
  });

  it('archives and replaces an answered question when its answer changes, but edits wording in place', async () => {
    const b = await superAdmin();
    const { sub } = await buildCourse(b);
    const saved = (
      await b.put(`/v1/admin/sub-chapters/${sub.id}/quiz`, { questions: sixQuestions() })
    ).body;
    const first = saved.questions[0];

    // A student has answered the first question.
    const user = await h.prisma.user.create({
      data: {
        email: 's@example.com',
        passwordHash: 'x',
        fullName: 'S',
        mobile: '+919800000000',
        stateCode: '27',
        profession: 'OTHER',
        referralCode: 'ABCD2345',
      },
    });
    const attempt = await h.prisma.quizAttempt.create({
      data: { userId: user.id, quizId: saved.id, attemptNumber: 1, isFirstAttempt: true },
    });
    await h.prisma.attemptAnswer.create({
      data: {
        attemptId: attempt.id,
        questionId: first.id,
        position: 1,
        optionOrder: [],
        selectedOptionId: first.options[0].id,
        isCorrect: true,
      },
    });

    const withIds = saved.questions.map(
      (q: {
        id: string;
        prompt: string;
        explanation: string;
        options: { id: string; text: string; isCorrect: boolean }[];
      }) => ({
        id: q.id,
        prompt: q.prompt,
        explanation: q.explanation,
        options: q.options.map((o) => ({ id: o.id, text: o.text, isCorrect: o.isCorrect })),
      }),
    );

    // Wording only: same question row.
    withIds[0].prompt = 'Reworded: which provision is the charging section?';
    const reworded = (await b.put(`/v1/admin/sub-chapters/${sub.id}/quiz`, { questions: withIds }))
      .body;
    expect(reworded.questions[0].id).toBe(first.id);

    // Correct answer changes: archived and replaced, past answer still points at the old row.
    withIds[0].options = withIds[0].options.map((o: { isCorrect: boolean }, i: number) => ({
      ...o,
      isCorrect: i === 1,
    }));
    const replaced = (await b.put(`/v1/admin/sub-chapters/${sub.id}/quiz`, { questions: withIds }))
      .body;
    expect(replaced.questions[0].id).not.toBe(first.id);
    expect(replaced.questions).toHaveLength(6);
    const old = await h.prisma.question.findUniqueOrThrow({ where: { id: first.id } });
    expect(old.archivedAt).not.toBeNull();
    const fresh = await h.prisma.question.findUniqueOrThrow({
      where: { id: replaced.questions[0].id },
    });
    expect(fresh.replacesId).toBe(first.id);
  });

  it('reorders chapters, and refuses an order built from a stale list', async () => {
    const b = await superAdmin();
    const { course } = await buildCourse(b);
    const second = (
      await b.post(`/v1/admin/courses/${course.id}/chapters`, {
        title: 'React fundamentals',
      })
    ).body;
    const tree = (await b.get(`/v1/admin/courses/${course.id}`)).body;
    const ids = tree.chapters.map((c: { id: string }) => c.id);

    expect(
      (await b.put(`/v1/admin/courses/${course.id}/chapters/order`, { ids: [ids[1]] })).status,
    ).toBe(409);
    expect(
      (await b.put(`/v1/admin/courses/${course.id}/chapters/order`, { ids: [ids[1], ids[0]] }))
        .status,
    ).toBe(204);
    const after = (await b.get(`/v1/admin/courses/${course.id}`)).body;
    expect(after.chapters[0].id).toBe(second.id);
  });

  it('will not delete a sub-chapter students have started', async () => {
    const b = await superAdmin();
    const { sub } = await buildCourse(b);
    const user = await h.prisma.user.create({
      data: {
        email: 's@example.com',
        passwordHash: 'x',
        fullName: 'S',
        mobile: '+919800000000',
        stateCode: '27',
        profession: 'OTHER',
        referralCode: 'ABCD2345',
      },
    });
    await h.prisma.lessonProgress.create({ data: { userId: user.id, subChapterId: sub.id } });
    const res = await b.delete(`/v1/admin/sub-chapters/${sub.id}`);
    expect(res.status).toBe(409);
  });
});

describe('PDF uploads', () => {
  const pdf = Buffer.from(
    '%PDF-1.4\n1 0 obj << /Type /Pages /Kids [] /Count 3 >> endobj\ntrailer << >>\n%%EOF\n',
  );

  it('stores a real PDF privately, reads its page count and streams it back to staff', async () => {
    const b = await superAdmin();
    const { sub } = await buildCourse(b);
    const res = await b.upload(
      `/v1/admin/sub-chapters/${sub.id}/resources`,
      { buffer: pdf, filename: 'notes.pdf', contentType: 'application/pdf' },
      { title: 'Closures notes' },
    );
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      title: 'Closures notes',
      pageCount: 3,
      fileSizeBytes: pdf.length,
    });
    expect(res.body.fileKey).toMatch(new RegExp(`^resources/${sub.id}/`));

    const file = await b.agent
      .get(`/v1/admin/resources/${res.body.id}/file`)
      .set('Origin', ADMIN_ORIGIN);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(Buffer.from(file.body).subarray(0, 5).toString()).toBe('%PDF-');

    expect((await b.delete(`/v1/admin/resources/${res.body.id}`)).status).toBe(204);
    expect(await h.prisma.resource.count()).toBe(0);
  });

  it('rejects a file that is not really a PDF', async () => {
    const b = await superAdmin();
    const { sub } = await buildCourse(b);
    const res = await b.upload(
      `/v1/admin/sub-chapters/${sub.id}/resources`,
      {
        buffer: Buffer.from('<html>not a pdf</html>'),
        filename: 'evil.pdf',
        contentType: 'application/pdf',
      },
      { title: 'Fake' },
    );
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('not_a_pdf');
  });
});

describe('coupons', () => {
  it('validates, stores flat amounts in paise, and refuses duplicate codes', async () => {
    const b = await superAdmin();
    const bad = await b.post('/v1/admin/coupons', { code: 'BIG', type: 'PERCENT', value: 120 });
    expect(bad.status).toBe(400);
    expect(bad.body.fieldErrors.value).toBeDefined();

    const flat = await b.post('/v1/admin/coupons', {
      code: 'team1000',
      type: 'FLAT',
      value: 1000,
      minOrderRupees: '10,000',
    });
    expect(flat.status).toBe(201);
    expect(flat.body).toMatchObject({
      code: 'TEAM1000',
      value: 100_000,
      minOrderPaise: 1_000_000,
    });
    expect(
      (await b.post('/v1/admin/coupons', { code: 'TEAM1000', type: 'FLAT', value: 500 })).status,
    ).toBe(409);

    const list = await b.get('/v1/admin/coupons');
    expect(list.body.coupons[0]).toMatchObject({
      code: 'TEAM1000',
      state: 'active',
      redemptionCount: 0,
    });
  });
});

describe('FAQ and legal CMS', () => {
  it('manages FAQ categories and questions', async () => {
    const b = await superAdmin();
    const cat = (await b.post('/v1/admin/faq/categories', { name: 'Access', slug: 'access' })).body;
    const q1 = (
      await b.post('/v1/admin/faq/questions', {
        categoryId: cat.id,
        question: 'How long is access?',
        answer: 'For 365 days.',
        published: true,
      })
    ).body;
    const q2 = (
      await b.post('/v1/admin/faq/questions', {
        categoryId: cat.id,
        question: 'Can I download?',
        answer: 'No, videos stream only.',
      })
    ).body;
    expect(
      (await b.put(`/v1/admin/faq/categories/${cat.id}/order`, { ids: [q2.id, q1.id] })).status,
    ).toBe(204);
    expect((await b.delete(`/v1/admin/faq/categories/${cat.id}`)).status).toBe(409);

    const pub = await browser(h, 'http://localhost:3000').get('/v1/public/faqs');
    expect(pub.body.categories[0].faqs.map((f: { question: string }) => f.question)).toEqual([
      'How long is access?',
    ]);
  });

  it('drafts, edits and publishes a new legal version; published versions are frozen', async () => {
    const editor = await signIn('Content', ['content.write']);
    const draft = await editor.post('/v1/admin/legal/terms/versions', {});
    expect(draft.status).toBe(409); // resetState left an unpublished version 2

    await h.prisma.legalDocumentVersion.updateMany({
      where: { document: { slug: 'terms' } },
      data: { publishedAt: new Date() },
    });
    const v3 = await editor.post('/v1/admin/legal/terms/versions', {});
    expect(v3.status).toBe(201);
    expect(v3.body).toMatchObject({ version: 3, body: 'v2', isDraft: true });

    const body =
      '## 1. Who we are\n\nWebwright Academy is operated by the academy. These terms govern the courses.';
    expect(
      (
        await editor.patch(`/v1/admin/legal/versions/${v3.body.id}`, {
          body,
          changeSummary: 'Rewritten',
        })
      ).status,
    ).toBe(200);

    // Publishing needs its own permission.
    expect(
      (
        await editor.post(`/v1/admin/legal/versions/${v3.body.id}/publish`, {
          reviewedByCounsel: true,
        })
      ).status,
    ).toBe(403);
    const publisher = await signIn('Legal', ['content.write', 'legal.publish']);
    const published = await publisher.post(`/v1/admin/legal/versions/${v3.body.id}/publish`, {
      reviewedByCounsel: true,
    });
    expect(published.status).toBe(200);
    expect(published.body.isDraft).toBe(false);

    expect(
      (await editor.patch(`/v1/admin/legal/versions/${v3.body.id}`, { body: `${body} More.` }))
        .status,
    ).toBe(409);
    const site = await browser(h, 'http://localhost:3000').get('/v1/public/legal/terms');
    expect(site.body).toMatchObject({ version: 3, isDraft: false, body });
  });
});

describe('enquiries inbox', () => {
  it('replies by email, records the reply and marks the enquiry replied', async () => {
    const b = await superAdmin();
    const enquiry = await h.prisma.enquiry.create({
      data: {
        name: 'Karan Malhotra',
        email: 'karan@example.com',
        subject: 'Firm rate',
        message: 'Is there a firm rate for 12 people?',
        consentGiven: true,
      },
    });
    const list = await b.get('/v1/admin/enquiries?status=NEW');
    expect(list.body.enquiries).toHaveLength(1);
    expect(list.body.counts).toMatchObject({ NEW: 1 });

    expect(
      (await b.post(`/v1/admin/enquiries/${enquiry.id}/notes`, { body: 'Check with accounts.' }))
        .status,
    ).toBe(201);
    const reply = await b.post(`/v1/admin/enquiries/${enquiry.id}/replies`, {
      subject: 'Re: Firm rate',
      body: 'Thank you for asking.\n\nWe offer firm invoices on your GSTIN.',
    });
    expect(reply.status).toBe(201);

    const [mail] = h.mail.to('karan@example.com');
    expect(mail?.subject).toBe('Re: Firm rate');
    expect(mail?.text).toContain('We offer firm invoices on your GSTIN.');

    const detail = (await b.get(`/v1/admin/enquiries/${enquiry.id}`)).body;
    expect(detail.status).toBe('REPLIED');
    expect(detail.replies[0].emailLog.status).toBe('SENT');
    expect(detail.notes[0].body).toBe('Check with accounts.');
    expect(detail.assignedTo.fullName).toBe('Super Admin User');
  });
});

describe('settings', () => {
  const settings = {
    company: {
      legalName: 'Webwright Academy LLP',
      gstin: '27AAPFU0939F1ZV',
      address: 'Mumbai 400001',
      stateCode: '27',
    },
    grievanceOfficer: {
      name: 'R. Iyer',
      email: 'grievance@webwrightacademy.com',
      phone: '+91 22 0000 0000',
    },
    gst: { sacCode: '999293', rateBps: 1800 },
    quiz: { failuresBeforeRewatch: 3 },
    playback: { maxSpeed: 1.5, pauseOnHiddenTab: false },
    auth: { maxActiveSessions: 1 },
    security: { adminIpAllowList: [] as string[] },
    certificate: { signatoryName: 'R. Iyer', signatoryTitle: 'Director' },
    chat: { blockedWords: ['spam'] },
  };

  it('saves company details and the public site shows them', async () => {
    const b = await superAdmin();
    const res = await b.put('/v1/admin/settings', settings);
    expect(res.status).toBe(200);
    expect(res.body.isPlaceholder).toBe(false);
    const info = await browser(h, 'http://localhost:3000').get('/v1/public/site-info');
    expect(info.body).toMatchObject({
      legalName: 'Webwright Academy LLP',
      gstin: '27AAPFU0939F1ZV',
      isPlaceholder: false,
    });
  });

  it('rejects an invalid GSTIN and an allow-list that would lock the admin out', async () => {
    const b = await superAdmin();
    const gst = await b.put('/v1/admin/settings', {
      ...settings,
      company: { ...settings.company, gstin: '27AAPFU0939F1ZA' },
    });
    expect(gst.status).toBe(400);
    expect(gst.body.fieldErrors['company.gstin']).toBeDefined();

    const lockout = await b.put('/v1/admin/settings', {
      ...settings,
      security: { adminIpAllowList: ['203.0.113.0/24'] },
    });
    expect(lockout.status).toBe(400);
    expect(lockout.body.code).toBe('would_lock_out');
  });
});

describe('staff accounts and roles', () => {
  it('creates staff with a one-time password that works, and never logs the hash', async () => {
    const b = await superAdmin();
    const role = await h.prisma.role.create({
      data: { name: 'Support', permissions: ['enquiries.read'] },
    });
    const res = await b.post('/v1/admin/users', {
      fullName: 'Neha Gupta',
      email: 'neha@codeforge.local',
      roleId: role.id,
    });
    expect(res.status).toBe(201);
    expect(res.body.temporaryPassword).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/);

    const login = await browser(h, ADMIN_ORIGIN).post('/v1/admin/auth/login', {
      email: 'neha@codeforge.local',
      password: res.body.temporaryPassword,
    });
    expect(login.status).toBe(200);

    const audit = await h.prisma.auditLog.findFirstOrThrow({ where: { action: 'admin.create' } });
    expect(JSON.stringify(audit)).not.toContain('argon2');
  });

  it('protects the last Super Admin and the signed-in admin from locking themselves out', async () => {
    const b = await superAdmin();
    const me = await h.prisma.adminUser.findFirstOrThrow({
      where: { email: 'super.admin@codeforge.local' },
    });
    expect((await b.patch(`/v1/admin/users/${me.id}`, { status: 'DISABLED' })).body.code).toBe(
      'self_disable',
    );
    expect((await b.post(`/v1/admin/users/${me.id}/reset-two-factor`)).body.code).toBe(
      'self_two_factor',
    );

    const superRole = await h.prisma.role.findFirstOrThrow({ where: { name: 'Super Admin' } });
    const edit = await b.patch(`/v1/admin/roles/${superRole.id}`, {
      name: 'Super Admin',
      permissions: [],
    });
    expect(edit.body.code).toBe('super_admin_locked');

    // A second Super Admin cannot be demoted while they are the only other one... but the first remains, so it is allowed.
    const other = await h.prisma.adminUser.create({
      data: {
        email: 'other@codeforge.local',
        passwordHash: 'x',
        fullName: 'Other',
        roleId: superRole.id,
      },
    });
    const support = await h.prisma.role.create({
      data: { name: 'Support', permissions: ['enquiries.read'] },
    });
    expect((await b.patch(`/v1/admin/users/${other.id}`, { roleId: support.id })).status).toBe(200);
    // Now "me" is the last Super Admin: disabling the role-holder through another path is refused.
    expect((await b.patch(`/v1/admin/users/${other.id}`, { roleId: superRole.id })).status).toBe(
      200,
    );
    await h.prisma.adminUser.update({ where: { id: me.id }, data: { status: 'DISABLED' } });
    const last = await b.patch(`/v1/admin/users/${other.id}`, { status: 'DISABLED' });
    expect([401, 409]).toContain(last.status); // signed out (disabled) or refused as the last Super Admin
  });

  it('resets two-factor and signs the account out everywhere', async () => {
    const b = await superAdmin();
    const role = await h.prisma.role.create({
      data: { name: 'Support', permissions: ['enquiries.read'] },
    });
    const target = await h.prisma.adminUser.create({
      data: {
        email: 't@codeforge.local',
        passwordHash: 'x',
        fullName: 'Target',
        roleId: role.id,
        totpSecretEnc: 'v1.x.y.z',
        totpEnabledAt: new Date(),
        recoveryCodeHashes: ['a'],
      },
    });
    expect((await b.post(`/v1/admin/users/${target.id}/reset-two-factor`)).status).toBe(200);
    const after = await h.prisma.adminUser.findUniqueOrThrow({ where: { id: target.id } });
    expect(after).toMatchObject({
      totpSecretEnc: null,
      totpEnabledAt: null,
      recoveryCodeHashes: [],
    });
  });

  it('creates custom roles and refuses to delete a role that has staff', async () => {
    const b = await superAdmin();
    const role = await b.post('/v1/admin/roles', {
      name: 'Accounts',
      permissions: ['payments.read', 'coupons.read'],
    });
    expect(role.status).toBe(201);
    expect((await b.post('/v1/admin/roles', { name: 'Accounts', permissions: [] })).status).toBe(
      409,
    );
    expect(
      (await b.post('/v1/admin/roles', { name: 'Bad', permissions: ['root.everything'] })).status,
    ).toBe(400);
    await h.prisma.adminUser.create({
      data: { email: 'acc@codeforge.local', passwordHash: 'x', fullName: 'Acc', roleId: role.body.id },
    });
    expect((await b.delete(`/v1/admin/roles/${role.body.id}`)).status).toBe(409);
  });
});

describe('audit log', () => {
  it('lists entries newest first with filters and paging', async () => {
    const b = await superAdmin();
    for (let i = 0; i < 3; i++)
      await b.post('/v1/admin/faq/categories', { name: `Category ${i}`, slug: `category-${i}` });
    const page = await b.get('/v1/admin/audit?limit=2&action=faq_category');
    expect(page.body.entries).toHaveLength(2);
    expect(page.body.entries[0].adminUser.fullName).toBe('Super Admin User');
    expect(page.body.nextBefore).toBeTruthy();
    const next = await b.get(
      `/v1/admin/audit?limit=2&action=faq_category&before=${encodeURIComponent(page.body.nextBefore)}`,
    );
    expect(next.body.entries).toHaveLength(1);
    expect(next.body.nextBefore).toBeNull();
    expect(page.body.filters.actions).toContain('faq_category.create');
  });
});

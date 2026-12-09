import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { browser, createHarness, resetState, type Harness } from './harness.js';

const SITE_ORIGIN = 'http://localhost:3000';
let h: Harness;

beforeAll(async () => {
  h = await createHarness();
});
afterAll(async () => {
  await h.close();
});

const site = () => browser(h, SITE_ORIGIN);
const day = 86_400_000;

async function seedCatalogue() {
  const faculty = await h.prisma.facultyProfile.create({
    data: {
      slug: 'r-iyer',
      name: 'R. Iyer',
      designation: 'Senior Full-Stack Engineer',
      bio: 'Builds production web apps.',
      published: true,
    },
  });
  const course = await h.prisma.course.create({
    data: {
      slug: 'full-stack-web-development',
      title: 'Full-Stack Web Development — Foundation',
      description: 'JavaScript and React fundamentals.',
      status: 'PUBLISHED',
      pricePaise: 1_499_900,
      priceIncludesGst: true,
      validityDays: 365,
      faculty: { create: { facultyId: faculty.id } },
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
                  title: 'Values, types and equality',
                  status: 'PUBLISHED',
                  video: {
                    create: {
                      provider: 'VDOCIPHER',
                      externalId: 'secret-video-id',
                      title: 'x',
                      durationSec: 1200,
                    },
                  },
                  quiz: {
                    create: {
                      status: 'PUBLISHED',
                      questions: {
                        create: [
                          {
                            position: 1,
                            prompt: 'Q',
                            options: { create: [{ position: 1, text: 'A', isCorrect: true }] },
                          },
                        ],
                      },
                    },
                  },
                },
                { position: 2, title: 'Unpublished lesson', status: 'DRAFT' },
              ],
            },
          },
          { position: 2, title: 'Draft chapter', status: 'DRAFT' },
        ],
      },
    },
  });
  await h.prisma.course.create({
    data: {
      slug: 'draft-course',
      title: 'Draft',
      description: 'x',
      pricePaise: 100,
      validityDays: 30,
    },
  });
  await h.prisma.contentBlock.create({
    data: {
      key: 'course:full-stack-web-development:planned-chapters',
      data: ['Warehousing', 'Baggage'],
    },
  });
  return course;
}

beforeEach(async () => {
  await resetState(h);
});

describe('published content', () => {
  it('lists published courses with price breakup and titles only — never video ids or answers', async () => {
    await seedCatalogue();
    const res = await site().get('/v1/public/courses');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toContain('s-maxage');
    expect(res.body.courses).toHaveLength(1);
    const course = res.body.courses[0];
    expect(course.chapters).toHaveLength(1);
    expect(course.chapters[0].subChapters.map((s: { title: string }) => s.title)).toEqual([
      'Values, types and equality',
    ]);
    expect(course.stats).toMatchObject({
      chapters: 1,
      subChapters: 1,
      recordedMinutes: 20,
      questionsPerTest: 3,
      questionPool: 6,
      passMark: 2,
    });
    expect(course.price.totalPaise).toBe(1_499_900);
    expect(course.plannedChapters).toEqual(['Warehousing', 'Baggage']);
    expect(course.faculty).toEqual([
      { slug: 'r-iyer', name: 'R. Iyer', designation: 'Senior Full-Stack Engineer', photoUrl: null },
    ]);

    const json = JSON.stringify(res.body);
    for (const secret of [
      'secret-video-id',
      'externalId',
      'isCorrect',
      'Unpublished lesson',
      'Draft chapter',
      '"id"',
    ]) {
      expect(json).not.toContain(secret);
    }
  });

  it('returns 404 for an unpublished or unknown course', async () => {
    await seedCatalogue();
    expect((await site().get('/v1/public/courses/draft-course')).status).toBe(404);
    expect((await site().get('/v1/public/courses/nope')).status).toBe(404);
    expect((await site().get('/v1/public/courses/full-stack-web-development')).status).toBe(200);
  });

  it('serves only published FAQs, grouped by category', async () => {
    await h.prisma.faqCategory.create({
      data: {
        slug: 'access',
        name: 'Access',
        faqs: {
          create: [
            { question: 'Published?', answer: 'Yes', published: true, position: 1 },
            { question: 'Hidden?', answer: 'No', published: false, position: 2 },
          ],
        },
      },
    });
    await h.prisma.faqCategory.create({ data: { slug: 'empty', name: 'Empty' } });
    const res = await site().get('/v1/public/faqs');
    expect(res.body.categories).toEqual([
      {
        slug: 'access',
        name: 'Access',
        faqs: [expect.objectContaining({ question: 'Published?' })],
      },
    ]);
  });

  it('serves the latest published legal version, or the latest draft before anything is published', async () => {
    // resetState creates "terms" and "privacy" with unpublished versions 1 and 2.
    const draft = await site().get('/v1/public/legal/terms');
    expect(draft.body).toMatchObject({ version: 2, isDraft: true, body: 'v2' });

    await h.prisma.legalDocumentVersion.updateMany({
      where: { version: 1, document: { slug: 'terms' } },
      data: { publishedAt: new Date(), isDraft: false },
    });
    const published = await site().get('/v1/public/legal/terms');
    expect(published.body).toMatchObject({ version: 1, isDraft: false, body: 'v1' });

    const list = await site().get('/v1/public/legal');
    expect(list.body.documents.map((d: { slug: string }) => d.slug)).toEqual(['terms', 'privacy']);
    expect((await site().get('/v1/public/legal/unknown')).status).toBe(404);
  });

  it('lists only active, in-date offers flagged for the pricing page', async () => {
    const now = Date.now();
    await h.prisma.coupon.createMany({
      data: [
        {
          code: 'SHOWN',
          type: 'PERCENT',
          value: 20,
          showOnPricing: true,
          appliesToAllCourses: true,
          validUntil: new Date(now + day),
        },
        {
          code: 'HIDDEN',
          type: 'PERCENT',
          value: 20,
          showOnPricing: false,
          appliesToAllCourses: true,
        },
        {
          code: 'OLD',
          type: 'PERCENT',
          value: 20,
          showOnPricing: true,
          appliesToAllCourses: true,
          validUntil: new Date(now - day),
        },
        {
          code: 'OFF',
          type: 'PERCENT',
          value: 20,
          showOnPricing: true,
          active: false,
          appliesToAllCourses: true,
        },
      ],
    });
    const res = await site().get('/v1/public/offers');
    expect(res.body.offers.map((o: { code: string }) => o.code)).toEqual(['SHOWN']);
  });
});

describe('coupon validation', () => {
  beforeEach(async () => {
    const course = await seedCatalogue();
    const now = Date.now();
    await h.prisma.coupon.create({
      data: {
        code: 'LAUNCH20',
        type: 'PERCENT',
        value: 20,
        maxDiscountPaise: 300_000,
        appliesToAllCourses: true,
      },
    });
    await h.prisma.coupon.create({
      data: {
        code: 'EXPIRED15',
        type: 'PERCENT',
        value: 15,
        appliesToAllCourses: true,
        validUntil: new Date(now - day),
      },
    });
    await h.prisma.coupon.create({ data: { code: 'OTHERCOURSE', type: 'FLAT', value: 50_000 } });
    await h.prisma.coupon.create({
      data: {
        code: 'BIGORDER',
        type: 'FLAT',
        value: 100_000,
        minOrderPaise: 2_000_000,
        courses: { create: { courseId: course.id } },
      },
    });
  });

  const validate = (code: string) =>
    site().post('/v1/public/coupons/validate', { code, courseSlug: 'full-stack-web-development' });

  it('returns the discounted breakup for a valid code (case-insensitive)', async () => {
    const res = await validate('launch20');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ valid: true, code: 'LAUNCH20' });
    expect(res.body.price).toMatchObject({
      discountPaise: 254_220,
      taxablePaise: 1_016_882,
      totalPaise: 1_199_921,
    });
  });

  it.each([
    ['NOSUCHCODE', 'not_found', 'This coupon code is not valid.'],
    ['EXPIRED15', 'expired', 'This coupon has expired.'],
    ['OTHERCOURSE', 'not_for_course', 'This coupon does not apply to this course.'],
    ['BIGORDER', 'min_order', 'This coupon needs an order of at least ₹20,000.'],
  ])('explains why %s is refused', async (code, reason, message) => {
    const res = await validate(code);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ valid: false, reason, message });
  });

  it('rejects a malformed code and limits repeated guessing', async () => {
    expect((await validate('!')).status).toBe(400);
    // 30 look-ups per 10 minutes per address; the 31st is refused.
    for (let i = 0; i < 30; i++) expect((await validate(`GUESS${i}`)).status).toBe(200);
    expect((await validate('GUESS99')).status).toBe(429);
  });
});

describe('enquiries ("Ask a question")', () => {
  const enquiry = {
    name: 'Karan Malhotra',
    email: 'Karan.Malhotra@Example.com',
    phone: '98110 00001',
    profession: 'SOFTWARE_DEVELOPER',
    subject: 'Firm registration',
    message: 'We are a firm of 12. Can invoices be raised on the firm GSTIN?',
    consent: true,
    turnstileToken: 'ok',
    sourcePage: '/contact',
  };

  it('stores the enquiry for the admin inbox and sends an acknowledgement with a reference', async () => {
    const res = await site().post('/v1/public/enquiries', enquiry);
    expect(res.status).toBe(201);
    expect(res.body.reference).toMatch(/^ENQ-[0-9A-F]{8}$/);

    const row = await h.prisma.enquiry.findFirstOrThrow();
    expect(row).toMatchObject({
      email: 'karan.malhotra@example.com',
      phone: '+919811000001',
      profession: 'SOFTWARE_DEVELOPER',
      status: 'NEW',
      consentGiven: true,
      sourcePage: '/contact',
    });
    expect(row.acknowledgedAt).not.toBeNull();

    const [mail] = h.mail.to('karan.malhotra@example.com');
    expect(mail?.subject).toBe(`We have received your question (${res.body.reference})`);
    expect(mail?.text).toContain('Firm registration');
  });

  it('accepts an enquiry without the optional fields', async () => {
    const res = await site().post('/v1/public/enquiries', {
      ...enquiry,
      phone: '',
      profession: '',
    });
    expect(res.status).toBe(201);
  });

  it('requires consent, a real message and the human check', async () => {
    const invalid = await site().post('/v1/public/enquiries', {
      ...enquiry,
      consent: false,
      message: 'Hi',
    });
    expect(invalid.status).toBe(400);
    expect(Object.keys(invalid.body.fieldErrors).sort()).toEqual(['consent', 'message']);

    const bot = await site().post('/v1/public/enquiries', { ...enquiry, turnstileToken: 'fail' });
    expect(bot.status).toBe(400);
    expect(await h.prisma.enquiry.count()).toBe(0);
  });

  it('limits enquiries from one address', async () => {
    for (let i = 0; i < 3; i++)
      expect((await site().post('/v1/public/enquiries', enquiry)).status).toBe(201);
    expect((await site().post('/v1/public/enquiries', enquiry)).status).toBe(429);
  });

  it('rejects a post from another website', async () => {
    const res = await browser(h, 'https://evil.example').post('/v1/public/enquiries', enquiry);
    expect(res.status).toBe(403);
  });
});

describe('certificate verification', () => {
  beforeEach(async () => {
    const course = await seedCatalogue();
    const user = await h.prisma.user.create({
      data: {
        email: 'aditi@example.com',
        passwordHash: 'x',
        fullName: 'Aditi Rao',
        mobile: '+919820000001',
        stateCode: '27',
        profession: 'SOFTWARE_DEVELOPER',
        referralCode: 'ABCD2345',
      },
    });
    const base = {
      userId: user.id,
      courseId: course.id,
      nameOnCertificate: 'Aditi Rao',
      completedAt: new Date('2026-10-30T10:00:00Z'),
    };
    await h.prisma.certificate.create({
      data: { ...base, certificateNumber: 'CFA-2026-000001', verificationId: 'AbCdEfGhIjKlMnOp' },
    });
    await h.prisma.certificate.create({
      data: {
        ...base,
        certificateNumber: 'CFA-2026-000002',
        verificationId: 'RevokedRevoked00',
        revokedAt: new Date(),
      },
    });
  });

  it('finds a certificate by its number or by the QR code id', async () => {
    for (const id of ['cfa-2026-000001', 'AbCdEfGhIjKlMnOp']) {
      const res = await site().get(`/v1/public/certificates/${id}`);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        status: 'valid',
        certificateNumber: 'CFA-2026-000001',
        holderName: 'Aditi Rao',
        courseTitle: 'Full-Stack Web Development — Foundation',
      });
      expect(JSON.stringify(res.body)).not.toContain('aditi@example.com');
    }
  });

  it('reports a revoked certificate without personal details', async () => {
    const res = await site().get('/v1/public/certificates/CFA-2026-000002');
    expect(res.body).toEqual({
      status: 'revoked',
      certificateNumber: 'CFA-2026-000002',
      revokedAt: expect.any(String),
    });
  });

  it('distinguishes "not found" from a malformed number', async () => {
    expect((await site().get('/v1/public/certificates/CFA-2026-999999')).status).toBe(404);
    const bad = await site().get('/v1/public/certificates/hello');
    expect(bad.status).toBe(400);
    expect(bad.body.message).toContain('CFA-2026-000123');
  });
});

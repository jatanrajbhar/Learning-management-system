import type { ApiEnv } from '@codeforge/validation';
import { financialYear } from '@codeforge/validation';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { signWebhookBody } from '../src/commerce/payment-gateway.js';
import { PaymentsService } from '../src/commerce/payments.service.js';
import { API_ENV } from '../src/config/env.js';
import { CONTENT_ACCESS, OUTLINE_ONLY } from '../src/learn/content-access.guard.js';
import { LearnContentController } from '../src/learn/learn-content.controller.js';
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
let storage: StorageService;

beforeAll(async () => {
  h = await createHarness();
  storage = h.app.get(StorageService);
  await storage.ensureBucket();
  env = h.app.get<ApiEnv>(API_ENV);
  env.ADMIN_REQUIRE_TOTP = false;
});
afterAll(async () => {
  env.ADMIN_REQUIRE_TOTP = true;
  await h.close();
});

type Agent = ReturnType<typeof browser>;
const FY = financialYear(new Date()).slice(2);
const PDF_SIZE = 1000;

let course: { id: string; slug: string };
let publishedSub: string;
let draftSub: string;
let resourceId: string;

async function setSupplier() {
  const values: Record<string, unknown> = {
    'company.legalName': 'Webwright Academy LLP',
    'company.gstin': '27AAPFU0939F1ZV',
    'company.address': 'Nariman Point, Mumbai 400021',
    'company.stateCode': '27',
    'company.isPlaceholder': false,
  };
  for (const [key, value] of Object.entries(values)) {
    await h.prisma.setting.upsert({
      where: { key },
      create: { key, value: value as never },
      update: { value: value as never },
    });
  }
  h.settings.invalidate();
}

async function seedCourse() {
  const created = await h.prisma.course.create({
    data: {
      slug: 'full-stack-web-development',
      title: 'Full-Stack Web Development — Foundation',
      description: 'JavaScript and React fundamentals.',
      status: 'PUBLISHED',
      pricePaise: 1_499_900,
      priceIncludesGst: true,
      validityDays: 365,
      chapters: {
        create: {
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
                    durationSec: 1260,
                    status: 'READY',
                  },
                },
                resources: {
                  create: {
                    title: 'Closures notes',
                    fileKey: 'test/section-12.pdf',
                    fileSizeBytes: PDF_SIZE,
                  },
                },
              },
              { position: 2, title: 'Unpublished draft', status: 'DRAFT' },
            ],
          },
        },
      },
    },
    include: { chapters: { include: { subChapters: { include: { resources: true } } } } },
  });
  const pdf = await PDFDocument.create();
  pdf.addPage();
  await storage.put('test/section-12.pdf', Buffer.from(await pdf.save()), 'application/pdf');
  const subs = created.chapters[0]!.subChapters;
  course = { id: created.id, slug: created.slug };
  publishedSub = subs.find((s) => s.status === 'PUBLISHED')!.id;
  draftSub = subs.find((s) => s.status === 'DRAFT')!.id;
  resourceId = subs.find((s) => s.status === 'PUBLISHED')!.resources[0]!.id;
}

/** Registers a student (and confirms the email unless told not to). */
async function student(
  overrides: Partial<typeof STUDENT> = {},
  opts: { verified?: boolean } = {},
): Promise<{ b: Agent; userId: string }> {
  const b = browser(h);
  const res = await b.post('/v1/auth/register', { ...STUDENT, ...overrides });
  expect(res.status).toBe(201);
  const user = await h.prisma.user.findUniqueOrThrow({
    where: { email: (overrides.email ?? STUDENT.email).toLowerCase() },
  });
  if (opts.verified !== false) {
    await h.prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
  }
  return { b, userId: user.id };
}

const BILLING = { stateCode: '27' };
const order = (b: Agent, extra: Record<string, unknown> = {}) =>
  b.post('/v1/checkout/orders', {
    courseSlug: course.slug,
    billing: BILLING,
    acceptTerms: true,
    ...extra,
  });

async function buy(b: Agent, extra: Record<string, unknown> = {}) {
  const created = await order(b, extra);
  expect(created.status).toBe(201);
  if (created.body.status === 'PAID') return created.body;
  const paid = await b.post(`/v1/checkout/orders/${created.body.id}/simulate`, {
    outcome: 'success',
  });
  expect(paid.status).toBe(200);
  expect(paid.body.status).toBe('PAID');
  return paid.body;
}

/** Posts a webhook exactly as Razorpay would. */
function webhook(event: object, opts: { eventId?: string; secret?: string } = {}) {
  const body = JSON.stringify({ entity: 'event', ...event });
  return browser(h)
    .agent.post('/v1/webhooks/razorpay')
    .set('Content-Type', 'application/json')
    .set('X-Razorpay-Signature', signWebhookBody(opts.secret ?? env.RAZORPAY_WEBHOOK_SECRET, body))
    .set('X-Razorpay-Event-Id', opts.eventId ?? `evt_${Math.random().toString(36).slice(2)}`)
    .send(body);
}

const captured = (
  razorpayOrderId: string,
  amount: number,
  id = `pay_${Math.random().toString(36).slice(2)}`,
) => ({
  event: 'payment.captured',
  payload: {
    payment: {
      entity: {
        id,
        amount,
        currency: 'INR',
        status: 'captured',
        order_id: razorpayOrderId,
        method: 'card',
      },
    },
  },
});

async function staff(permissions: string[], role = 'Accounts'): Promise<Agent> {
  const email = `${role.toLowerCase()}@codeforge.local`;
  await createAdmin(h, { email, password: 'Staff-Password-2026', role, permissions });
  const b = browser(h, ADMIN_ORIGIN);
  expect(
    (await b.post('/v1/admin/auth/login', { email, password: 'Staff-Password-2026' })).status,
  ).toBe(200);
  return b;
}

beforeEach(async () => {
  await resetState(h);
  await setSupplier();
  await seedCourse();
});

// ---------------------------------------------------------------------------

describe('DEMO_MODE', () => {
  it('allows the fake-gateway "simulate payment" step in production only with DEMO_MODE on', () => {
    const payments = h.app.get(PaymentsService);
    const original = { nodeEnv: env.NODE_ENV, demoMode: env.DEMO_MODE };
    try {
      env.NODE_ENV = 'production';
      env.DEMO_MODE = false;
      expect(payments.simulationAllowed).toBe(false);
      env.DEMO_MODE = true;
      expect(payments.simulationAllowed).toBe(true);
    } finally {
      env.NODE_ENV = original.nodeEnv;
      env.DEMO_MODE = original.demoMode;
    }
  });
});

describe('subscription gating', () => {
  it('every content route declares its access rule (fails closed if one is added without it)', () => {
    const proto = LearnContentController.prototype as unknown as Record<string, unknown>;
    const routes = Object.getOwnPropertyNames(proto).filter(
      (name) =>
        name !== 'constructor' && Reflect.getMetadata('path', proto[name] as object) !== undefined,
    );
    expect(routes.length).toBeGreaterThanOrEqual(4);
    for (const name of routes) {
      const handler = proto[name] as object;
      const declared =
        Reflect.getMetadata(CONTENT_ACCESS, handler) ?? Reflect.getMetadata(OUTLINE_ONLY, handler);
      expect(declared, `${name} has no @ContentAccess or @OutlineOnly`).toBeDefined();
    }
  });

  it('without a subscription a student sees the outline only — no ids, no content', async () => {
    const { b } = await student();
    const outline = await b.get(`/v1/learn/courses/${course.slug}`);
    expect(outline.status).toBe(200);
    expect(outline.body.access.active).toBe(false);
    const subs = outline.body.chapters[0].subChapters;
    expect(subs).toHaveLength(1); // the draft is not listed
    expect(subs[0]).toMatchObject({ id: null, state: 'locked', durationMinutes: 21, pdfCount: 1 });
    expect(JSON.stringify(outline.body)).not.toContain('secret-video-id');

    for (const path of [
      `/v1/learn/sub-chapters/${publishedSub}`,
      `/v1/learn/resources/${resourceId}/file`,
    ]) {
      const res = await b.get(path);
      expect(res.status, path).toBe(403);
      expect(res.body.code).toBe('not_entitled');
    }
    expect((await browser(h).get(`/v1/learn/sub-chapters/${publishedSub}`)).status).toBe(401);
  });

  it('a subscriber can open published content, but never drafts', async () => {
    const { b } = await student();
    await buy(b);
    const outline = await b.get(`/v1/learn/courses/${course.slug}`);
    expect(outline.body.access.active).toBe(true);
    expect(outline.body.chapters[0].subChapters[0].id).toBe(publishedSub);

    const sub = await b.get(`/v1/learn/sub-chapters/${publishedSub}`);
    expect(sub.status).toBe(200);
    expect(sub.body.resources[0].id).toBe(resourceId);
    expect(JSON.stringify(sub.body)).not.toContain('secret-video-id');
    const file = await b.get(`/v1/learn/resources/${resourceId}/file`);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    expect(file.headers['cache-control']).toBe('private, no-store');

    expect((await b.get(`/v1/learn/sub-chapters/${draftSub}`)).status).toBe(404);
  });

  it('expired and revoked access stop content immediately', async () => {
    const { b, userId } = await student();
    await buy(b);
    await h.prisma.entitlement.updateMany({
      where: { userId },
      data: { validUntil: new Date(Date.now() - 1000) },
    });
    expect((await b.get(`/v1/learn/sub-chapters/${publishedSub}`)).status).toBe(403);
    await h.prisma.entitlement.updateMany({
      where: { userId },
      data: { validUntil: new Date(Date.now() + 86_400_000), revokedAt: new Date() },
    });
    expect((await b.get(`/v1/learn/sub-chapters/${publishedSub}`)).status).toBe(403);
  });
});

// ---------------------------------------------------------------------------

describe('checkout', () => {
  it('quotes CGST + SGST in the supplier state and IGST elsewhere; a GSTIN decides the place of supply', async () => {
    const { b } = await student();
    const intra = await b.post('/v1/checkout/quote', {
      courseSlug: course.slug,
      billing: { stateCode: '27' },
    });
    expect(intra.status).toBe(200);
    expect(intra.body.price).toMatchObject({
      totalPaise: 1_499_900,
      cgstPaise: 114_399,
      sgstPaise: 114_399,
      igstPaise: 0,
    });

    const inter = await b.post('/v1/checkout/quote', {
      courseSlug: course.slug,
      billing: { stateCode: '29' },
    });
    expect(inter.body.price).toMatchObject({
      totalPaise: 1_499_900,
      cgstPaise: 0,
      igstPaise: 228_798,
    });

    const b2b = await b.post('/v1/checkout/quote', {
      courseSlug: course.slug,
      billing: {
        stateCode: '27',
        gstin: '29ABCDE1234F1ZW',
        legalName: 'Rao & Co',
        address: 'MG Road, Bengaluru',
      },
    });
    expect(b2b.body.placeOfSupply).toBe('29');
    expect(b2b.body.price.igstPaise).toBeGreaterThan(0);

    // Name and address are needed for the invoice, so the order (not the quote) requires them.
    const missing = await order(b, { billing: { stateCode: '27', gstin: '29ABCDE1234F1ZW' } });
    expect(missing.status).toBe(400);
    expect(Object.keys(missing.body.fieldErrors)).toEqual(
      expect.arrayContaining(['billing.legalName']),
    );
  });

  it('requires a confirmed email and accepted terms before an order is created', async () => {
    const { b } = await student({}, { verified: false });
    const res = await order(b);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('email_unverified');
    const noTerms = await b.post('/v1/checkout/orders', {
      courseSlug: course.slug,
      billing: BILLING,
    });
    expect(noTerms.status).toBe(400);
    expect(await h.prisma.order.count()).toBe(0);
  });

  it('creates one open order, reuses it on a second click, and records the terms consent', async () => {
    const { b, userId } = await student();
    const first = await order(b);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ status: 'CREATED', totalPaise: 1_499_900 });
    expect(first.body.reference).toMatch(/^CFA-ORD-\d{4}-000001$/);
    expect(first.body.payment).toMatchObject({
      provider: 'fake',
      simulated: true,
      amountPaise: 1_499_900,
    });
    expect(first.body.payment.razorpayOrderId).toMatch(/^order_fake_/);

    const again = await order(b);
    expect(again.body.id).toBe(first.body.id);
    expect(await h.prisma.consent.count({ where: { userId, purpose: 'TERMS' } })).toBe(3); // registration + 2 clicks
    expect(await h.prisma.entitlement.count()).toBe(0);
  });

  it('a payment counts only after a correctly signed webhook', async () => {
    const { b } = await student();
    const created = (await order(b)).body;
    const forged = await webhook(captured(created.payment.razorpayOrderId, 1_499_900), {
      secret: 'wrong-secret-0123456789',
    });
    expect(forged.status).toBe(400);
    expect(forged.body.code).toBe('invalid_signature');
    const unsigned = await browser(h)
      .agent.post('/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify(captured(created.payment.razorpayOrderId, 1_499_900)));
    expect(unsigned.status).toBe(400);
    expect((await b.get(`/v1/checkout/orders/${created.id}`)).body.status).toBe('CREATED');

    const ok = await webhook(captured(created.payment.razorpayOrderId, 1_499_900));
    expect(ok.status).toBe(200);
    expect(ok.body.status).toBe('fulfilled');
    const after = (await b.get(`/v1/checkout/orders/${created.id}`)).body;
    expect(after.status).toBe('PAID');
    expect(after.invoice.invoiceNumber).toBe(`CFA/${FY}/00001`);
    expect(new Date(after.accessUntil).getTime()).toBeGreaterThan(Date.now() + 364 * 86_400_000);
  });

  it('is idempotent: repeated, duplicate and simultaneous webhooks grant access and invoice once', async () => {
    const { b } = await student();
    const created = (await order(b)).body;
    const event = captured(created.payment.razorpayOrderId, 1_499_900, 'pay_same');

    const [one, two] = await Promise.all([
      webhook(event, { eventId: 'evt_a' }),
      webhook(event, { eventId: 'evt_b' }),
    ]);
    expect([one.body.status, two.body.status].sort()).toEqual(['already_paid', 'fulfilled']);
    expect((await webhook(event, { eventId: 'evt_a' })).body.status).toBe('duplicate');
    const orderPaid = { event: 'order.paid', payload: event.payload };
    expect((await webhook(orderPaid)).body.status).toBe('already_paid');

    expect(await h.prisma.entitlement.count()).toBe(1);
    expect(await h.prisma.invoice.count()).toBe(1);
    expect(await h.prisma.payment.count()).toBe(1);
  });

  it('does not fulfil a payment for the wrong amount', async () => {
    const { b } = await student();
    const created = (await order(b)).body;
    const res = await webhook(captured(created.payment.razorpayOrderId, 100));
    expect(res.body.status).toBe('amount_mismatch');
    expect(await h.prisma.entitlement.count()).toBe(0);
    expect((await h.prisma.webhookEvent.findFirstOrThrow()).error).toBe('amount_mismatch');
  });

  it('a declined payment leaves the order open with the reason, and the student can pay again', async () => {
    const { b } = await student();
    const created = (await order(b)).body;
    const failed = await b.post(`/v1/checkout/orders/${created.id}/simulate`, {
      outcome: 'failure',
    });
    expect(failed.body.status).toBe('CREATED');
    expect(failed.body.lastFailure.message).toMatch(/declined/);
    const paid = await b.post(`/v1/checkout/orders/${created.id}/simulate`, { outcome: 'success' });
    expect(paid.body.status).toBe('PAID');
  });

  it('emails the receipt with the invoice PDF, which only its owner can download', async () => {
    const { b } = await student();
    const paid = await buy(b);
    const mail = h.mail.to(STUDENT.email).find((m) => m.subject.startsWith('Payment received'));
    expect(mail?.subject).toBe(`Payment received — invoice CFA/${FY}/00001`);
    expect(mail?.attachments?.[0]?.filename).toBe(`CFA-${FY}-00001.pdf`);
    expect(mail?.attachments?.[0]?.content.subarray(0, 5).toString()).toBe('%PDF-');

    const pdf = await b.get(`/v1/me/invoices/${paid.invoice.id}/pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    const list = await b.get('/v1/me/orders');
    expect(list.body.orders[0]).toMatchObject({
      status: 'PAID',
      invoice: { number: `CFA/${FY}/00001` },
    });

    const { b: other } = await student({ email: 'other@example.com', mobile: '98200 00002' });
    expect((await other.get(`/v1/me/invoices/${paid.invoice.id}/pdf`)).status).toBe(404);
  });

  it('numbers invoices consecutively across students', async () => {
    const first = await student();
    const second = await student({ email: 'second@example.com', mobile: '98200 00003' });
    await buy(first.b);
    await buy(second.b);
    const numbers = (await h.prisma.invoice.findMany({ orderBy: { issuedAt: 'asc' } })).map(
      (i) => i.invoiceNumber,
    );
    expect(numbers).toEqual([`CFA/${FY}/00001`, `CFA/${FY}/00002`]);
  });

  it('applies a coupon to the taxable value and enforces once-per-student', async () => {
    await h.prisma.coupon.create({
      data: {
        code: 'FIRST10',
        type: 'PERCENT',
        value: 10,
        appliesToAllCourses: true,
        firstPurchaseOnly: true,
      },
    });
    const { b } = await student();
    const quote = await b.post('/v1/checkout/quote', {
      courseSlug: course.slug,
      couponCode: 'first10',
      billing: BILLING,
    });
    expect(quote.body.coupon).toMatchObject({ valid: true, code: 'FIRST10' });
    expect(quote.body.price).toMatchObject({
      discountPaise: 127_110,
      taxablePaise: 1_143_992,
      totalPaise: 1_349_910,
    });

    const paid = await buy(b, { couponCode: 'FIRST10' });
    expect(paid.totalPaise).toBe(1_349_910);
    expect(await h.prisma.couponRedemption.count()).toBe(1);

    const again = await b.post('/v1/checkout/quote', {
      courseSlug: course.slug,
      couponCode: 'FIRST10',
      billing: BILLING,
    });
    expect(again.body.coupon).toMatchObject({ valid: false });
    expect(again.body.price.discountPaise).toBe(0);
  });

  it('a 100% coupon grants access at once with a ₹0 invoice and no payment (plan decision D4)', async () => {
    await h.prisma.coupon.create({
      data: { code: 'STAFF100', type: 'PERCENT', value: 100, appliesToAllCourses: true },
    });
    const { b } = await student();
    const res = await order(b, { couponCode: 'STAFF100' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'PAID', totalPaise: 0, payment: null });
    expect(res.body.invoice.invoiceNumber).toBe(`CFA/${FY}/00001`);
    const entitlement = await h.prisma.entitlement.findFirstOrThrow();
    expect(entitlement.source).toBe('COUPON_FULL');
    expect(await h.prisma.payment.count()).toBe(0);
    const invoice = await h.prisma.invoice.findFirstOrThrow();
    expect(invoice).toMatchObject({ totalPaise: 0, discountPaise: 1_271_102, taxablePaise: 0 });
  });

  it('refuses a second purchase while access is running, and a renewal starts when access ends', async () => {
    const { b, userId } = await student();
    await buy(b);
    const blocked = await order(b);
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('already_subscribed');

    const endsIn10Days = new Date(Date.now() + 10 * 86_400_000);
    await h.prisma.entitlement.updateMany({
      where: { userId },
      data: { validUntil: endsIn10Days },
    });
    await buy(b);
    const [, renewal] = await h.prisma.entitlement.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
    expect(renewal!.validFrom.getTime()).toBe(endsIn10Days.getTime());
  });
});

// ---------------------------------------------------------------------------

describe('refunds and credit notes (ADMIN)', () => {
  it('a partial refund paid outside Razorpay issues a credit note and keeps access if asked', async () => {
    const { b } = await student();
    const paid = await buy(b);
    const admin = await staff(['payments.read', 'payments.refund']);
    h.mail.clear();

    const res = await admin.post(`/v1/admin/orders/${paid.id}/refunds`, {
      amountRupees: '5,000',
      reason: 'Goodwill refund after a scheduling problem.',
      revokeAccess: false,
      method: 'manual',
    });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('PROCESSED');

    const detail = (await admin.get(`/v1/admin/orders/${paid.id}`)).body;
    expect(detail.status).toBe('PARTIALLY_REFUNDED');
    expect(detail.refundablePaise).toBe(1_499_900 - 500_000);
    const note = detail.invoice.creditNotes[0];
    expect(note.creditNoteNumber).toBe(`CN/${FY}/00001`);
    expect(note.totalPaise).toBe(500_000);
    expect(note.taxablePaise + note.cgstPaise + note.sgstPaise).toBe(500_000);
    expect((await b.get(`/v1/learn/sub-chapters/${publishedSub}`)).status).toBe(200);

    const mail = h.mail.to(STUDENT.email)[0];
    expect(mail?.subject).toBe(`Refund processed — credit note CN/${FY}/00001`);
    expect(mail?.attachments?.[0]?.filename).toBe(`CN-${FY}-00001.pdf`);

    const tooMuch = await admin.post(`/v1/admin/orders/${paid.id}/refunds`, {
      amountRupees: '10,000',
      reason: 'More than is left on the invoice.',
      revokeAccess: false,
      method: 'manual',
    });
    expect(tooMuch.status).toBe(400);
    expect(tooMuch.body.fieldErrors.amountRupees).toMatch(/At most ₹9999\.00/);
  });

  it('a full refund through Razorpay completes on the refund webhook, revokes access and reverses the invoice exactly', async () => {
    const { b } = await student();
    const paid = await buy(b);
    const admin = await staff(['payments.read', 'payments.refund']);
    await admin.post(`/v1/admin/orders/${paid.id}/refunds`, {
      amountRupees: '4,999',
      reason: 'Refund within 7 days.',
      revokeAccess: false,
      method: 'razorpay',
    });
    const res = await admin.post(`/v1/admin/orders/${paid.id}/refunds`, {
      amountRupees: '10,000',
      reason: 'Balance refunded; access ended.',
      revokeAccess: true,
      method: 'razorpay',
    });
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('PROCESSED');

    const detail = (await admin.get(`/v1/admin/orders/${paid.id}`)).body;
    expect(detail.status).toBe('REFUNDED');
    expect(detail.refundablePaise).toBe(0);
    expect(
      detail.refunds.every((r: { razorpayRefundId: string }) =>
        r.razorpayRefundId.startsWith('rfnd_fake_'),
      ),
    ).toBe(true);
    const notes = detail.invoice.creditNotes as {
      taxablePaise: number;
      cgstPaise: number;
      sgstPaise: number;
      totalPaise: number;
    }[];
    const sum = (k: 'taxablePaise' | 'cgstPaise' | 'sgstPaise' | 'totalPaise') =>
      notes.reduce((s, n) => s + n[k], 0);
    expect(sum('totalPaise')).toBe(detail.invoice.totalPaise);
    expect(sum('taxablePaise')).toBe(detail.invoice.taxablePaise);
    expect(sum('cgstPaise')).toBe(detail.invoice.cgstPaise);
    expect(sum('sgstPaise')).toBe(detail.invoice.sgstPaise);

    expect((await b.get(`/v1/learn/sub-chapters/${publishedSub}`)).status).toBe(403);
    // Plan decision D5: documents stay available after access ends.
    expect((await b.get(`/v1/me/invoices/${paid.invoice.id}/pdf`)).status).toBe(200);
  });

  it('refunds need their own permission, and every refund is audited', async () => {
    const { b } = await student();
    const paid = await buy(b);
    const viewer = await staff(['payments.read'], 'Viewer');
    const body = {
      amountRupees: '100',
      reason: 'Not allowed for viewers.',
      revokeAccess: false,
      method: 'manual',
    };
    expect((await viewer.post(`/v1/admin/orders/${paid.id}/refunds`, body)).status).toBe(403);

    const refunder = await staff(['payments.read', 'payments.refund'], 'Accounts');
    expect((await refunder.post(`/v1/admin/orders/${paid.id}/refunds`, body)).status).toBe(201);
    expect(
      await h.prisma.auditLog.count({ where: { action: 'order.refund', entityId: paid.id } }),
    ).toBe(1);
  });

  it('lists, searches and exports orders as CSV without spreadsheet formulas', async () => {
    const { b } = await student();
    const paid = await buy(b, {
      billing: {
        stateCode: '27',
        gstin: '29ABCDE1234F1ZW',
        legalName: '=HYPERLINK("x") & Co',
        address: 'MG Road, Bengaluru',
      },
    });
    const admin = await staff(['payments.read']);

    const list = await admin.get('/v1/admin/orders?status=PAID');
    expect(list.body.total).toBe(1);
    expect(list.body.summary).toMatchObject({ paidCount: 1, paidPaise: 1_499_900 });
    expect(
      (await admin.get(`/v1/admin/orders?q=${encodeURIComponent(`CFA/${FY}/00001`)}`)).body.total,
    ).toBe(1);
    expect((await admin.get('/v1/admin/orders?q=nobody')).body.total).toBe(0);

    const csv = await admin.get('/v1/admin/orders/export');
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toMatch(/^text\/csv/);
    expect(csv.text).toContain(paid.reference);
    expect(csv.text).toContain(`"'=HYPERLINK(""x"") & Co"`);
    expect(csv.text).toContain('14999.00');

    const resend = await admin.post(`/v1/admin/invoices/${paid.invoice.id}/resend`);
    expect(resend.status).toBe(200);
    expect((await admin.get(`/v1/admin/invoices/${paid.invoice.id}/pdf`)).status).toBe(200);
  });
});

// ---------------------------------------------------------------------------

describe('referrals (SPEC §2.11)', () => {
  const REFEREE = {
    email: 'rahul.mehta@example.com',
    mobile: '98200 00002',
    fullName: 'Rahul Mehta',
  };
  const PERMS = [
    'students.read',
    'students.write',
    'settings.write',
    'payments.read',
    'payments.refund',
  ];

  /** The referrer registers first; the referee registers on another device with their code. */
  async function pair(refereeOverrides: Record<string, unknown> = {}) {
    const referrer = await student();
    const code = (await h.prisma.user.findUniqueOrThrow({ where: { id: referrer.userId } }))
      .referralCode;
    const referee = await student({
      ...REFEREE,
      referralCode: code,
      ...refereeOverrides,
    } as Partial<typeof STUDENT>);
    return { referrer, referee, code };
  }

  async function rule(admin: Agent, body: Record<string, unknown>, enable = true) {
    const created = await admin.post('/v1/admin/referral-rules', body);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.enabled).toBe(false); // every rule starts disabled
    if (enable) {
      const on = await admin.post(`/v1/admin/referral-rules/${created.body.id}/enabled`, {
        enabled: true,
      });
      expect(on.status).toBe(200);
    }
    return created.body.id as string;
  }

  const EXTENSION = {
    name: 'Referrer gets 30 days',
    rewardType: 'ACCESS_EXTENSION',
    recipient: 'REFERRER',
    config: { extensionDays: 30 },
  };

  it('marks the referral SUBSCRIBED on the first paid order and rewards nothing while rules are disabled', async () => {
    const { referrer, referee } = await pair();
    const admin = await staff(PERMS, 'Support');
    await rule(admin, EXTENSION, false);

    const paid = await buy(referee.b);
    const referral = await h.prisma.referral.findFirstOrThrow();
    expect(referral).toMatchObject({
      status: 'SUBSCRIBED',
      flagged: false,
      qualifyingOrderId: paid.id,
    });
    expect(referral.subscribedAt).not.toBeNull();
    expect(await h.prisma.referralReward.count()).toBe(0);

    const page = await referrer.b.get('/v1/learn/referrals');
    expect(page.status).toBe(200);
    expect(page.body.code).toMatch(/^[23456789A-HJKMNP-Z]{8}$/);
    expect(page.body.link).toContain(`/register?ref=${page.body.code}`);
    expect(page.body.counts).toEqual({ registered: 1, subscribed: 1 });
    expect(page.body.referrals[0]).toMatchObject({ name: 'Rahul M.', status: 'SUBSCRIBED' });
    expect(JSON.stringify(page.body)).not.toContain(REFEREE.email);
    expect(page.body.rewards).toEqual([]);
  });

  it('applies enabled rules: an access extension for the referrer and a single-use coupon for the referee', async () => {
    const { referrer, referee } = await pair();
    await buy(referrer.b);
    const before = await h.prisma.entitlement.findFirstOrThrow({
      where: { userId: referrer.userId },
    });
    const admin = await staff(PERMS, 'Support');
    await rule(admin, EXTENSION);
    await rule(admin, {
      name: 'Referee gets 10% off',
      rewardType: 'DISCOUNT_COUPON',
      recipient: 'REFEREE',
      config: { percentOff: 10, validDays: 60 },
    });
    await rule(admin, {
      name: 'Cashback of 500 rupees',
      rewardType: 'CASHBACK_CREDIT',
      recipient: 'REFERRER',
      config: { amountRupees: '500' },
    });

    await buy(referee.b);
    const after = await h.prisma.entitlement.findFirstOrThrow({ where: { id: before.id } });
    expect(after.validUntil.getTime() - before.validUntil.getTime()).toBe(30 * 86_400_000);

    const rewards = await h.prisma.referralReward.findMany({ include: { rule: true } });
    const byType = Object.fromEntries(rewards.map((r) => [r.rule.rewardType, r]));
    expect(byType.ACCESS_EXTENSION).toMatchObject({
      status: 'ISSUED',
      recipientUserId: referrer.userId,
    });
    expect(byType.DISCOUNT_COUPON).toMatchObject({
      status: 'ISSUED',
      recipientUserId: referee.userId,
    });
    // No wallet exists, so cashback waits for an admin to pay it.
    const cashback = byType.CASHBACK_CREDIT!;
    expect(cashback.status).toBe('PENDING');
    expect(cashback.rule.config).toEqual({ amountPaise: 50_000 });
    const code = (byType.DISCOUNT_COUPON!.details as { couponCode: string }).couponCode;
    expect(await h.prisma.coupon.findUniqueOrThrow({ where: { code } })).toMatchObject({
      type: 'PERCENT',
      usageLimit: 1,
      perUserLimit: 1,
    });

    const page = await referrer.b.get('/v1/learn/referrals');
    expect(page.body.rewards.map((r: { type: string }) => r.type).sort()).toEqual([
      'ACCESS_EXTENSION',
      'CASHBACK_CREDIT',
    ]);

    const paidOut = await admin.post(`/v1/admin/referral-rewards/${cashback.id}/mark-issued`);
    expect(paidOut.body.status).toBe('ISSUED');
    expect((await admin.post(`/v1/admin/referral-rewards/${cashback.id}/cancel`)).status).toBe(409);
    // A rule that has given rewards cannot be deleted, only disabled.
    expect((await admin.delete(`/v1/admin/referral-rules/${cashback.ruleId}`)).status).toBe(409);
    expect(await h.prisma.auditLog.count({ where: { action: { startsWith: 'referral_' } } })).toBe(
      7,
    );
  });

  it('a full refund of the qualifying order voids the referral', async () => {
    const { referee } = await pair();
    const paid = await buy(referee.b);
    const admin = await staff(PERMS, 'Support');
    const res = await admin.post(`/v1/admin/orders/${paid.id}/refunds`, {
      amountRupees: '14,999',
      reason: 'Refunded in full on request.',
      revokeAccess: true,
      method: 'manual',
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect((await h.prisma.referral.findFirstOrThrow()).status).toBe('VOID');
  });

  it('holds rewards for a flagged referral until an admin clears it', async () => {
    const { referrer, referee } = await pair({ mobile: STUDENT.mobile });
    await buy(referrer.b);
    const admin = await staff(PERMS, 'Support');
    await rule(admin, EXTENSION);
    await buy(referee.b);
    const referral = await h.prisma.referral.findFirstOrThrow();
    expect(referral.flagged).toBe(true);
    expect((await h.prisma.referralReward.findFirstOrThrow()).status).toBe('PENDING');

    const list = await admin.get('/v1/admin/referrals?status=flagged');
    expect(list.body.total).toBe(1);
    expect(list.body.summary).toMatchObject({
      total: 1,
      subscribed: 1,
      flagged: 1,
      conversion: 100,
    });

    expect((await admin.post(`/v1/admin/referrals/${referral.id}/clear-flag`)).status).toBe(200);
    expect((await h.prisma.referralReward.findFirstOrThrow()).status).toBe('ISSUED');
    expect((await h.prisma.referral.findFirstOrThrow()).flagged).toBe(false);
  });

  it('validates rule settings per reward type and needs settings.write to change rules', async () => {
    const admin = await staff(PERMS, 'Support');
    const bad = await admin.post('/v1/admin/referral-rules', {
      name: 'Too much',
      rewardType: 'DISCOUNT_COUPON',
      recipient: 'BOTH',
      config: { percentOff: 150, validDays: 30 },
    });
    expect(bad.status).toBe(400);
    expect(bad.body.fieldErrors['config.percentOff']).toBeDefined();
    const viewer = await staff(['students.read'], 'Viewer');
    expect((await viewer.get('/v1/admin/referral-rules')).status).toBe(200);
    expect((await viewer.post('/v1/admin/referral-rules', EXTENSION)).status).toBe(403);
  });
});

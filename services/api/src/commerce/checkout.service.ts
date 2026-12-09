import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Course, Order, User } from '@codeforge/db';
import {
  computePrice,
  istYear,
  orderReference,
  placeOfSupply,
  taxModeFor,
  type ApiEnv,
  type BillingData,
  type CouponRecord,
  type PriceBreakup,
} from '@codeforge/validation';
import { ApiError } from '../common/api-error.js';
import type { ClientInfo } from '../common/http.js';
import { API_ENV } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { RateLimitService } from '../security/rate-limit.service.js';
import { SettingsService, type Supplier } from '../settings/settings.service.js';
import { BillingDocumentsService } from './billing-documents.service.js';
import { CouponService } from './coupon.service.js';
import { EntitlementService, RENEWAL_WINDOW_DAYS } from './entitlement.service.js';
import { PAYMENT_GATEWAY, type PaymentGateway } from './payment-gateway.js';
import { PaymentsService } from './payments.service.js';
import { nextInSeries } from './sequence.js';

interface QuoteInput {
  courseSlug: string;
  couponCode: string | null;
  billing: BillingData;
}

/** Orders older than this are not reused for a second click on "Pay". */
const REUSE_MS = 30 * 60 * 1000;
/** Razorpay's smallest charge is ₹1. */
const MIN_CHARGE_PAISE = 100;

@Injectable()
export class CheckoutService {
  private readonly logger = new Logger(CheckoutService.name);

  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly coupons: CouponService,
    private readonly entitlements: EntitlementService,
    private readonly payments: PaymentsService,
    private readonly documents: BillingDocumentsService,
    private readonly rateLimits: RateLimitService,
  ) {}

  private async publishedCourse(slug: string): Promise<Course> {
    const course = await this.prisma.course.findFirst({ where: { slug, status: 'PUBLISHED' } });
    if (!course) throw new ApiError(404, 'not_found', 'That course is not open for enrolment.');
    return course;
  }

  /**
   * The price a student would pay, with the coupon checked against every rule including the
   * per-student ones. Coupon problems are returned (not thrown) so the page can show them.
   */
  async quote(user: User, input: QuoteInput) {
    const course = await this.publishedCourse(input.courseSlug);
    const supplier = await this.settings.supplier();
    const coupon = input.couponCode
      ? await this.resolveCoupon(user, course, input.couponCode)
      : null;
    const price = this.price(course, supplier, input.billing, coupon?.ok ? coupon.record : null);
    const current = await this.entitlements.active(user.id, course.id);
    return {
      course: {
        id: course.id,
        slug: course.slug,
        title: course.title,
        validityDays: course.validityDays,
      },
      price,
      coupon: coupon
        ? coupon.ok
          ? { valid: true as const, code: coupon.code, description: coupon.description }
          : { valid: false as const, code: input.couponCode, message: coupon.message }
        : null,
      placeOfSupply: placeOfSupply(input.billing.stateCode, input.billing.gstin),
      currentAccessUntil: current?.validUntil ?? null,
      canPurchase: await this.entitlements.canPurchase(user.id, course.id),
      checkoutOpen: this.checkoutOpen(supplier),
      emailVerified: Boolean(user.emailVerifiedAt),
    };
  }

  /** Production sells only once the invoice details are real (SPEC §2.13). */
  private checkoutOpen(supplier: Supplier): boolean {
    if (this.env.NODE_ENV !== 'production') return true;
    return supplier.ready && (Boolean(supplier.gstin) || supplier.gstRateBps === 0);
  }

  private price(
    course: Course,
    supplier: Supplier,
    billing: BillingData,
    coupon: CouponRecord | null,
  ): PriceBreakup {
    return computePrice({
      listPricePaise: course.pricePaise,
      priceIncludesGst: course.priceIncludesGst,
      gstRateBps: supplier.gstRateBps,
      taxMode: taxModeFor(supplier.stateCode, placeOfSupply(billing.stateCode, billing.gstin)),
      coupon,
    });
  }

  private async resolveCoupon(user: User, course: Course, code: string) {
    const found = await this.coupons.findByCode(code);
    if (!found) return { ok: false as const, message: 'This coupon code is not valid.' };
    const [userRedemptions, paidOrders] = await Promise.all([
      this.prisma.couponRedemption.count({ where: { userId: user.id, couponId: found.coupon.id } }),
      this.prisma.order.count({ where: { userId: user.id, paidAt: { not: null } } }),
    ]);
    const check = this.coupons.check(found, course, new Date(), {
      userRedemptionCount: userRedemptions,
      isFirstPurchase: paidOrders === 0,
    });
    if (!check.ok) return { ok: false as const, message: check.message };
    return {
      ok: true as const,
      id: found.coupon.id,
      code: found.coupon.code,
      description: found.coupon.description,
      record: found.record,
    };
  }

  async createOrder(user: User, input: QuoteInput, client: ClientInfo) {
    await this.rateLimits.enforce(`rl:checkout:user:${user.id}`, 20, 10 * 60);
    if (!user.emailVerifiedAt) {
      throw ApiError.forbidden(
        'email_unverified',
        'Confirm your email address first: your invoice and receipts are sent there.',
      );
    }
    const course = await this.publishedCourse(input.courseSlug);
    const supplier = await this.settings.supplier();
    if (!this.checkoutOpen(supplier)) {
      throw ApiError.conflict(
        'checkout_unavailable',
        'Payments are not open yet. Please try again later.',
      );
    }
    if (!(await this.entitlements.canPurchase(user.id, course.id))) {
      throw ApiError.conflict(
        'already_subscribed',
        `You already have access to this course. Renewal opens ${RENEWAL_WINDOW_DAYS} days before it ends.`,
      );
    }
    let couponId: string | null = null;
    let couponRecord: CouponRecord | null = null;
    if (input.couponCode) {
      const coupon = await this.resolveCoupon(user, course, input.couponCode);
      if (!coupon.ok)
        throw ApiError.badRequest('coupon_invalid', coupon.message, { couponCode: coupon.message });
      couponId = coupon.id;
      couponRecord = coupon.record;
    }
    const price = this.price(course, supplier, input.billing, couponRecord);
    if (price.totalPaise > 0 && price.totalPaise < MIN_CHARGE_PAISE) {
      throw ApiError.badRequest(
        'amount_too_small',
        'Online payments must be at least ₹1. Remove the coupon or contact us.',
      );
    }
    const pos = placeOfSupply(input.billing.stateCode, input.billing.gstin);
    const terms = await this.prisma.legalDocumentVersion.findFirst({
      where: { document: { slug: 'terms' } },
      orderBy: { version: 'desc' },
      select: { id: true },
    });
    await this.prisma.consent.create({
      data: {
        userId: user.id,
        purpose: 'TERMS',
        granted: true,
        documentVersionId: terms?.id ?? null,
        ipAddress: client.ip,
        userAgent: client.userAgent ?? null,
      },
    });

    // A second click on "Pay" within half an hour reuses the same open order.
    const reusable = await this.prisma.order.findFirst({
      where: {
        userId: user.id,
        courseId: course.id,
        status: 'CREATED',
        couponId,
        totalPaise: price.totalPaise,
        placeOfSupplyStateCode: pos,
        buyerGstin: input.billing.gstin,
        razorpayOrderId: { not: null },
        createdAt: { gt: new Date(Date.now() - REUSE_MS) },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (reusable) return this.view(reusable, course, user);

    const now = new Date();
    const order = await this.prisma.$transaction(
      async (tx) => {
        const sequence = await nextInSeries(tx, 'ORDER', String(istYear(now)));
        const created = await tx.order.create({
          data: {
            reference: orderReference(istYear(now), sequence),
            userId: user.id,
            courseId: course.id,
            couponId,
            listPricePaise: price.listPricePaise,
            priceIncludesGst: price.priceIncludesGst,
            discountPaise: price.discountPaise,
            taxablePaise: price.taxablePaise,
            gstRateBps: price.gstRateBps,
            taxMode: price.taxMode,
            cgstPaise: price.cgstPaise,
            sgstPaise: price.sgstPaise,
            igstPaise: price.igstPaise,
            totalPaise: price.totalPaise,
            placeOfSupplyStateCode: pos,
            buyerGstin: input.billing.gstin,
            buyerLegalName: input.billing.legalName,
            buyerAddress: input.billing.address,
          },
        });
        if (price.totalPaise > 0) return { order: created, invoiceId: null };
        // Plan decision D4: a 100% coupon takes no payment; access and a ₹0 invoice are immediate.
        const invoice = await this.payments.completeOrder(
          tx,
          created,
          supplier,
          now,
          'COUPON_FULL',
        );
        return { order: created, invoiceId: invoice.id };
      },
      { timeout: 20_000 },
    );

    if (order.invoiceId) {
      await this.documents.dispatch({ kind: 'invoice', id: order.invoiceId });
      const paid = await this.prisma.order.findUniqueOrThrow({ where: { id: order.order.id } });
      return this.view(paid, course, user);
    }

    try {
      const gatewayOrder = await this.gateway.createOrder({
        amountPaise: price.totalPaise,
        receipt: order.order.reference,
        notes: { orderId: order.order.id, course: course.slug },
      });
      const saved = await this.prisma.order.update({
        where: { id: order.order.id },
        data: { razorpayOrderId: gatewayOrder.id },
      });
      return this.view(saved, course, user);
    } catch (error) {
      this.logger.error(
        `Gateway order for ${order.order.reference}: ${error instanceof Error ? error.message : error}`,
      );
      await this.prisma.order.update({
        where: { id: order.order.id },
        data: { status: 'CANCELLED' },
      });
      throw new ApiError(
        502,
        'payment_unavailable',
        'The payment service did not respond. Please try again.',
      );
    }
  }

  /** The student's own order, for the payment page to poll after Razorpay closes. */
  async orderForStudent(user: User, orderId: string) {
    const order = await this.prisma.order.findFirst({ where: { id: orderId, userId: user.id } });
    if (!order) throw new ApiError(404, 'not_found', 'That order was not found.');
    const course = await this.prisma.course.findUniqueOrThrow({ where: { id: order.courseId } });
    return this.view(order, course, user);
  }

  async simulate(user: User, orderId: string, outcome: 'success' | 'failure') {
    const order = await this.prisma.order.findFirst({ where: { id: orderId, userId: user.id } });
    if (!order) throw new ApiError(404, 'not_found', 'That order was not found.');
    if (order.status !== 'CREATED')
      throw ApiError.conflict('order_closed', 'This order is no longer open.');
    await this.payments.simulatePayment(order, outcome);
    return this.orderForStudent(user, orderId);
  }

  private async view(order: Order, course: Course, user: User) {
    const [invoice, entitlement, lastFailure] = await Promise.all([
      this.prisma.invoice.findUnique({
        where: { orderId: order.id },
        select: { id: true, invoiceNumber: true },
      }),
      this.prisma.entitlement.findUnique({
        where: { orderId: order.id },
        select: { validUntil: true },
      }),
      this.prisma.payment.findFirst({
        where: { orderId: order.id, status: 'FAILED' },
        orderBy: { createdAt: 'desc' },
        select: { errorDescription: true, createdAt: true },
      }),
    ]);
    const open = order.status === 'CREATED' && order.razorpayOrderId;
    return {
      id: order.id,
      reference: order.reference,
      status: order.status,
      totalPaise: order.totalPaise,
      course: { slug: course.slug, title: course.title },
      invoice,
      accessUntil: entitlement?.validUntil ?? null,
      lastFailure: lastFailure
        ? {
            message: lastFailure.errorDescription ?? 'The payment did not go through.',
            at: lastFailure.createdAt,
          }
        : null,
      payment: open
        ? {
            provider: this.gateway.name,
            simulated: this.payments.simulationAllowed,
            keyId: this.gateway.keyId,
            razorpayOrderId: order.razorpayOrderId,
            amountPaise: order.totalPaise,
            currency: 'INR',
            name: 'Webwright Academy',
            description: course.title,
            prefill: { name: user.fullName, email: user.email, contact: user.mobile },
          }
        : null,
    };
  }
}

import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, type EntitlementSource, type Order } from '@codeforge/db';
import type { ApiEnv, RefundData } from '@codeforge/validation';
import { randomBytes } from 'node:crypto';
import { ApiError } from '../common/api-error.js';
import { API_ENV } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { SettingsService, type Supplier } from '../settings/settings.service.js';
import { ReferralService } from '../referrals/referral.service.js';
import { BillingDocumentsService } from './billing-documents.service.js';
import { EntitlementService } from './entitlement.service.js';
import {
  isValidWebhookSignature,
  PAYMENT_GATEWAY,
  signWebhookBody,
  type PaymentGateway,
} from './payment-gateway.js';

/** The parts of Razorpay's payment and refund entities that we use. */
interface RzpPayment {
  id: string;
  amount: number;
  currency: string;
  status: string;
  order_id: string;
  method?: string;
  error_code?: string | null;
  error_description?: string | null;
}
interface RzpRefund {
  id: string;
  payment_id: string;
  amount: number;
  status: string;
  notes?: Record<string, string> | unknown[];
}
interface RzpEvent {
  event: string;
  payload: {
    payment?: { entity: RzpPayment };
    refund?: { entity: RzpRefund };
  };
}

export type WebhookOutcome =
  | 'fulfilled'
  | 'already_paid'
  | 'duplicate'
  | 'payment_failed'
  | 'refund_processed'
  | 'refund_failed'
  | 'ignored'
  | 'unknown_order'
  | 'amount_mismatch';

const PAID_STATES = new Set(['PAID', 'REFUNDED', 'PARTIALLY_REFUNDED']);
const TX = { timeout: 20_000, maxWait: 10_000 };

/**
 * Payments, fulfilment and refunds (SPEC §2.13). A payment counts only when Razorpay's signed
 * webhook says it was captured; the browser's "payment succeeded" callback is never trusted.
 * Every step is idempotent: the event id is stored once, the order row is locked while it is
 * fulfilled, and an order that is already paid is left alone.
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly entitlements: EntitlementService,
    private readonly documents: BillingDocumentsService,
    private readonly referrals: ReferralService,
  ) {}

  // -------------------------------------------------------------------------
  // Webhook
  // -------------------------------------------------------------------------

  async handleWebhook(
    rawBody: Buffer | undefined,
    signature: string | undefined,
    eventIdHeader: string | undefined,
  ): Promise<WebhookOutcome> {
    if (
      !rawBody ||
      !isValidWebhookSignature(this.env.RAZORPAY_WEBHOOK_SECRET, rawBody, signature)
    ) {
      throw ApiError.badRequest('invalid_signature', 'Webhook signature does not match.');
    }
    let event: RzpEvent;
    try {
      event = JSON.parse(rawBody.toString('utf8')) as RzpEvent;
    } catch {
      throw ApiError.badRequest('invalid_payload', 'Webhook body is not JSON.');
    }
    // Razorpay sends a unique id per event; retries of the same event reuse it.
    const eventId = eventIdHeader?.slice(0, 100) || `sha:${signWebhookBody('id', rawBody)}`;

    const stored = await this.storeEvent(eventId, event);
    if (stored === 'processed') return 'duplicate';

    try {
      const outcome = await this.apply(event);
      await this.prisma.webhookEvent.update({
        where: { provider_eventId: { provider: 'razorpay', eventId } },
        data: {
          processedAt: new Date(),
          error: ['unknown_order', 'amount_mismatch'].includes(outcome) ? outcome : null,
        },
      });
      if (outcome === 'unknown_order' || outcome === 'amount_mismatch') {
        this.logger.error(`Razorpay ${event.event} ${eventId}: ${outcome}`);
      }
      return outcome;
    } catch (error) {
      await this.prisma.webhookEvent.update({
        where: { provider_eventId: { provider: 'razorpay', eventId } },
        data: { error: error instanceof Error ? error.message.slice(0, 500) : 'unknown' },
      });
      throw error; // 500: Razorpay retries the event.
    }
  }

  private async storeEvent(
    eventId: string,
    event: RzpEvent,
  ): Promise<'new' | 'retry' | 'processed'> {
    try {
      await this.prisma.webhookEvent.create({
        data: {
          provider: 'razorpay',
          eventId,
          eventType: String(event.event).slice(0, 80),
          payload: event as unknown as Prisma.InputJsonValue,
        },
      });
      return 'new';
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002')
        throw error;
      const existing = await this.prisma.webhookEvent.findUniqueOrThrow({
        where: { provider_eventId: { provider: 'razorpay', eventId } },
      });
      // A failed earlier attempt is retried; fulfilment itself is idempotent.
      return existing.processedAt ? 'processed' : 'retry';
    }
  }

  private async apply(event: RzpEvent): Promise<WebhookOutcome> {
    const payment = event.payload.payment?.entity;
    const refund = event.payload.refund?.entity;
    switch (event.event) {
      case 'payment.captured':
      case 'order.paid':
        return payment ? this.fulfil(payment) : 'ignored';
      case 'payment.failed':
        return payment ? this.recordFailedPayment(payment) : 'ignored';
      case 'refund.processed':
        return refund ? this.refundProcessed(refund) : 'ignored';
      case 'refund.failed':
        return refund ? this.refundFailed(refund) : 'ignored';
      default:
        return 'ignored';
    }
  }

  // -------------------------------------------------------------------------
  // Fulfilment
  // -------------------------------------------------------------------------

  private async fulfil(p: RzpPayment): Promise<WebhookOutcome> {
    const supplier = await this.settings.supplier();
    const now = new Date();
    const result = await this.prisma.$transaction(async (tx) => {
      const order = await this.lockOrder(tx, { razorpayOrderId: p.order_id });
      if (!order) return { outcome: 'unknown_order' as const };

      const amountOk = p.amount === order.totalPaise && p.currency === 'INR';
      await tx.payment.upsert({
        where: { razorpayPaymentId: p.id },
        create: {
          orderId: order.id,
          razorpayPaymentId: p.id,
          status: 'CAPTURED',
          method: p.method ?? null,
          amountPaise: p.amount,
          capturedAt: now,
          raw: p as unknown as Prisma.InputJsonValue,
        },
        update: { status: 'CAPTURED', capturedAt: now, method: p.method ?? null },
      });
      if (!amountOk) return { outcome: 'amount_mismatch' as const };
      if (PAID_STATES.has(order.status)) return { outcome: 'already_paid' as const };

      const invoice = await this.completeOrder(tx, order, supplier, now, 'PAYMENT');
      return { outcome: 'fulfilled' as const, invoiceId: invoice.id };
    }, TX);

    if (result.outcome === 'fulfilled' && result.invoiceId) {
      await this.documents.dispatch({ kind: 'invoice', id: result.invoiceId });
    }
    return result.outcome;
  }

  /**
   * Marks the order paid and grants access: coupon redemption, entitlement and invoice, all in
   * the caller's transaction. Used for captured payments and for orders a coupon makes free.
   */
  async completeOrder(
    tx: Prisma.TransactionClient,
    order: Order,
    supplier: Supplier,
    now: Date,
    source: EntitlementSource,
  ) {
    await tx.order.update({ where: { id: order.id }, data: { status: 'PAID', paidAt: now } });
    if (order.couponId) {
      await tx.couponRedemption.create({
        data: {
          couponId: order.couponId,
          userId: order.userId,
          orderId: order.id,
          discountPaise: order.discountPaise,
        },
      });
    }
    const course = await tx.course.findUniqueOrThrow({ where: { id: order.courseId } });
    const period = await this.entitlements.periodFor(
      tx,
      order.userId,
      order.courseId,
      course.validityDays,
      now,
    );
    await tx.entitlement.create({
      data: {
        userId: order.userId,
        courseId: order.courseId,
        source,
        orderId: order.id,
        ...period,
      },
    });
    // SPEC §2.11: the referee's first paid order converts the referral (and applies enabled rules).
    await this.referrals.onOrderPaid(tx, order);
    return this.documents.issueInvoice(tx, order.id, supplier, now);
  }

  private async recordFailedPayment(p: RzpPayment): Promise<WebhookOutcome> {
    const order = await this.prisma.order.findUnique({ where: { razorpayOrderId: p.order_id } });
    if (!order) return 'unknown_order';
    await this.prisma.payment.upsert({
      where: { razorpayPaymentId: p.id },
      create: {
        orderId: order.id,
        razorpayPaymentId: p.id,
        status: 'FAILED',
        method: p.method ?? null,
        amountPaise: p.amount,
        errorCode: p.error_code ?? null,
        errorDescription: p.error_description ?? null,
        raw: p as unknown as Prisma.InputJsonValue,
      },
      // A capture that arrived first wins over a late failure for the same payment.
      update: {},
    });
    // The order stays open: Razorpay lets the student try again on the same order.
    return 'payment_failed';
  }

  private async lockOrder(
    tx: Prisma.TransactionClient,
    by: { id: string } | { razorpayOrderId: string },
  ): Promise<Order | null> {
    const rows =
      'id' in by
        ? await tx.$queryRaw<
            { id: string }[]
          >`SELECT id FROM "Order" WHERE id = ${by.id}::uuid FOR UPDATE`
        : await tx.$queryRaw<
            { id: string }[]
          >`SELECT id FROM "Order" WHERE "razorpayOrderId" = ${by.razorpayOrderId} FOR UPDATE`;
    if (!rows[0]) return null;
    return tx.order.findUniqueOrThrow({ where: { id: rows[0].id } });
  }

  // -------------------------------------------------------------------------
  // Refunds (ADMIN)
  // -------------------------------------------------------------------------

  async refund(
    adminId: string,
    orderId: string,
    input: RefundData,
  ): Promise<{ refundId: string; status: 'PENDING' | 'PROCESSED' }> {
    const supplier = await this.settings.supplier();
    const now = new Date();
    const created = await this.prisma.$transaction(async (tx) => {
      const order = await this.lockOrder(tx, { id: orderId });
      if (!order) throw new ApiError(404, 'not_found', 'That order was not found.');
      if (order.status !== 'PAID' && order.status !== 'PARTIALLY_REFUNDED') {
        throw ApiError.conflict('not_refundable', 'Only paid orders can be refunded.');
      }
      const [refunds, payment] = await Promise.all([
        tx.refund.findMany({ where: { orderId, status: { not: 'FAILED' } } }),
        tx.payment.findFirst({ where: { orderId, status: 'CAPTURED' } }),
      ]);
      const refundable = order.totalPaise - refunds.reduce((s, r) => s + r.amountPaise, 0);
      if (input.amountRupees > refundable) {
        const max = (refundable / 100).toFixed(2);
        throw ApiError.badRequest('amount_too_high', `At most ₹${max} can still be refunded.`, {
          amountRupees: `At most ₹${max} can still be refunded.`,
        });
      }
      if (input.method === 'razorpay' && !payment) {
        throw ApiError.conflict(
          'no_captured_payment',
          'There is no captured Razorpay payment to refund. Record the refund as paid outside Razorpay.',
        );
      }
      const refund = await tx.refund.create({
        data: {
          orderId,
          paymentId: payment?.id ?? null,
          amountPaise: input.amountRupees,
          reason: input.reason,
          revokedAccess: input.revokeAccess,
          createdByAdminId: adminId,
        },
      });
      const creditNoteId =
        input.method === 'manual' ? await this.processRefund(tx, refund.id, supplier, now) : null;
      return { refund, order, payment, creditNoteId };
    }, TX);

    if (input.method === 'manual') {
      if (created.creditNoteId)
        await this.documents.dispatch({ kind: 'credit-note', id: created.creditNoteId });
      return { refundId: created.refund.id, status: 'PROCESSED' };
    }

    let gatewayRefund: { id: string; status: 'pending' | 'processed' | 'failed' };
    try {
      gatewayRefund = await this.gateway.refund({
        paymentId: created.payment!.razorpayPaymentId,
        amountPaise: created.refund.amountPaise,
        notes: { refundId: created.refund.id, order: created.order.reference },
      });
    } catch (error) {
      await this.prisma.refund.update({
        where: { id: created.refund.id },
        data: { status: 'FAILED' },
      });
      this.logger.error(
        `Refund ${created.refund.id}: ${error instanceof Error ? error.message : error}`,
      );
      throw new ApiError(
        502,
        'refund_failed',
        'Razorpay did not accept the refund. Nothing was refunded.',
      );
    }
    await this.prisma.refund.update({
      where: { id: created.refund.id },
      data: { razorpayRefundId: gatewayRefund.id },
    });

    const entity: RzpRefund = {
      id: gatewayRefund.id,
      payment_id: created.payment!.razorpayPaymentId,
      amount: created.refund.amountPaise,
      status: 'processed',
      notes: { refundId: created.refund.id },
    };
    if (gatewayRefund.status === 'processed') {
      await this.refundProcessed(entity);
    } else if (this.gateway.name === 'fake') {
      // Local: Razorpay would confirm with a webhook a few seconds later; send one now.
      await this.deliverSigned({ event: 'refund.processed', payload: { refund: { entity } } });
    }
    const after = await this.prisma.refund.findUniqueOrThrow({ where: { id: created.refund.id } });
    return { refundId: after.id, status: after.status === 'PROCESSED' ? 'PROCESSED' : 'PENDING' };
  }

  private async findRefund(r: RzpRefund) {
    const byGateway = await this.prisma.refund.findUnique({ where: { razorpayRefundId: r.id } });
    if (byGateway) return byGateway;
    // The webhook can arrive before our own request has stored Razorpay's refund id.
    const notes = r.notes && !Array.isArray(r.notes) ? r.notes : {};
    const id = typeof notes.refundId === 'string' ? notes.refundId : null;
    return id && /^[0-9a-f-]{36}$/i.test(id)
      ? this.prisma.refund.findUnique({ where: { id } })
      : null;
  }

  private async refundProcessed(r: RzpRefund): Promise<WebhookOutcome> {
    const found = await this.findRefund(r);
    if (!found) return 'unknown_order';
    const supplier = await this.settings.supplier();
    const creditNoteId = await this.prisma.$transaction(async (tx) => {
      await this.lockOrder(tx, { id: found.orderId });
      const refund = await tx.refund.findUniqueOrThrow({ where: { id: found.id } });
      if (refund.status === 'PROCESSED') return null;
      if (!refund.razorpayRefundId) {
        await tx.refund.update({ where: { id: refund.id }, data: { razorpayRefundId: r.id } });
      }
      return this.processRefund(tx, refund.id, supplier, new Date());
    }, TX);
    if (creditNoteId) await this.documents.dispatch({ kind: 'credit-note', id: creditNoteId });
    return 'refund_processed';
  }

  private async refundFailed(r: RzpRefund): Promise<WebhookOutcome> {
    const found = await this.findRefund(r);
    if (!found) return 'unknown_order';
    if (found.status === 'PENDING') {
      await this.prisma.refund.update({ where: { id: found.id }, data: { status: 'FAILED' } });
    }
    return 'refund_failed';
  }

  /** Completes a refund: order state, access, credit note. Returns the credit note id. */
  private async processRefund(
    tx: Prisma.TransactionClient,
    refundId: string,
    supplier: Supplier,
    now: Date,
  ): Promise<string | null> {
    const refund = await tx.refund.update({
      where: { id: refundId },
      data: { status: 'PROCESSED', processedAt: now },
      include: { order: true },
    });
    const processed = await tx.refund.aggregate({
      where: { orderId: refund.orderId, status: 'PROCESSED' },
      _sum: { amountPaise: true },
    });
    const full = (processed._sum.amountPaise ?? 0) >= refund.order.totalPaise;
    await tx.order.update({
      where: { id: refund.orderId },
      data: { status: full ? 'REFUNDED' : 'PARTIALLY_REFUNDED' },
    });
    if (full && refund.paymentId) {
      await tx.payment.update({ where: { id: refund.paymentId }, data: { status: 'REFUNDED' } });
    }
    if (full) await this.referrals.onOrderRefunded(tx, refund.orderId);
    if (refund.revokedAccess) {
      await tx.entitlement.updateMany({
        where: { orderId: refund.orderId, revokedAt: null },
        data: { revokedAt: now, revokedReason: `Refunded: ${refund.reason}`.slice(0, 300) },
      });
    }
    const note = await this.documents.issueCreditNote(tx, refund.id, supplier, now);
    return note?.id ?? null;
  }

  // -------------------------------------------------------------------------
  // Local development: simulated Razorpay
  // -------------------------------------------------------------------------

  get simulationAllowed(): boolean {
    return this.gateway.name === 'fake' && (this.env.NODE_ENV !== 'production' || this.env.DEMO_MODE);
  }

  /** Sends the webhook Razorpay would send, signed with the real secret, through handleWebhook. */
  async simulatePayment(order: Order, outcome: 'success' | 'failure'): Promise<WebhookOutcome> {
    if (!this.simulationAllowed || !order.razorpayOrderId) {
      throw new ApiError(
        404,
        'not_found',
        'Simulated payments are only available in local development.',
      );
    }
    const payment: RzpPayment = {
      id: `pay_fake_${randomBytes(9).toString('base64url')}`,
      amount: order.totalPaise,
      currency: 'INR',
      status: outcome === 'success' ? 'captured' : 'failed',
      order_id: order.razorpayOrderId,
      method: 'upi',
      error_code: outcome === 'success' ? null : 'BAD_REQUEST_ERROR',
      error_description:
        outcome === 'success' ? null : 'Payment was declined by the bank (simulated).',
    };
    return this.deliverSigned({
      event: outcome === 'success' ? 'payment.captured' : 'payment.failed',
      payload: { payment: { entity: payment } },
    });
  }

  private deliverSigned(event: RzpEvent): Promise<WebhookOutcome> {
    const body = Buffer.from(
      JSON.stringify({ entity: 'event', ...event, created_at: Math.floor(Date.now() / 1000) }),
    );
    return this.handleWebhook(
      body,
      signWebhookBody(this.env.RAZORPAY_WEBHOOK_SECRET, body),
      `evt_fake_${randomBytes(9).toString('base64url')}`,
    );
  }
}

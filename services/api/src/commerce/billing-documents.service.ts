import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { CreditNote, Invoice, Prisma } from '@codeforge/db';
import {
  creditNoteAmounts,
  documentNumber,
  financialYear,
  formatInr,
  remainingOnInvoice,
  type ApiEnv,
} from '@codeforge/validation';
import { Queue, Worker } from 'bullmq';
import { Redis } from 'ioredis';
import { API_ENV } from '../config/env.js';
import { PrismaService } from '../database/prisma.service.js';
import { EmailService } from '../email/email.service.js';
import type { Supplier } from '../settings/settings.service.js';
import { StorageService } from '../storage/storage.service.js';
import { nextInSeries } from './sequence.js';
import { renderTaxDocument, type TaxDocumentData } from './tax-document-pdf.js';

type DocumentJob = { kind: 'invoice' | 'credit-note'; id: string };

const QUEUE = 'billing-documents';
const dayFmt = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' });
const fileName = (number: string) => `${number.replace(/\//g, '-')}.pdf`;

/**
 * Tax invoices and credit notes (SPEC §2.13). Numbers and amounts are fixed inside the payment
 * or refund transaction; the PDF and the email follow on a BullMQ worker with retries, so a slow
 * PDF render or mail provider never holds up a webhook. Both steps are idempotent.
 */
@Injectable()
export class BillingDocumentsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BillingDocumentsService.name);
  private queue?: Queue<DocumentJob>;
  private worker?: Worker<DocumentJob>;
  private connections: Redis[] = [];

  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly email: EmailService,
  ) {}

  onModuleInit(): void {
    // Same switch as email: queued in development and production, inline in automated tests.
    if (this.env.EMAIL_DELIVERY !== 'queue') return;
    const connection = () => {
      const redis = new Redis(this.env.REDIS_URL, { maxRetriesPerRequest: null });
      this.connections.push(redis);
      return redis;
    };
    this.queue = new Queue<DocumentJob>(QUEUE, { connection: connection() });
    this.worker = new Worker<DocumentJob>(QUEUE, (job) => this.process(job.data), {
      connection: connection(),
      concurrency: 2,
    });
    this.worker.on('failed', (job, error) =>
      this.logger.warn(
        `Document job ${job?.id} failed (attempt ${job?.attemptsMade}): ${error.message}`,
      ),
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
    await Promise.all(this.connections.map((c) => c.quit().catch(() => undefined)));
  }

  // -------------------------------------------------------------------------
  // Issuing (inside the caller's transaction)
  // -------------------------------------------------------------------------

  /** Numbers and snapshots the invoice for a paid order. Call after the entitlement exists. */
  async issueInvoice(
    tx: Prisma.TransactionClient,
    orderId: string,
    supplier: Supplier,
    issuedAt: Date,
  ): Promise<Invoice> {
    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { user: true, course: true, entitlement: true },
    });
    const fy = financialYear(issuedAt);
    const number = documentNumber('INVOICE', fy, await nextInSeries(tx, 'INVOICE', fy));
    const access = order.entitlement
      ? ` (${dayFmt.format(order.entitlement.validFrom)} to ${dayFmt.format(order.entitlement.validUntil)})`
      : '';
    return tx.invoice.create({
      data: {
        orderId: order.id,
        invoiceNumber: number,
        financialYear: fy,
        issuedAt,
        isSpecimen: !supplier.ready,
        supplierLegalName: supplier.legalName,
        supplierGstin: supplier.gstin,
        supplierAddress: supplier.address,
        supplierStateCode: supplier.stateCode || '00',
        buyerName: order.buyerLegalName ?? order.user.fullName,
        buyerEmail: order.user.email,
        buyerGstin: order.buyerGstin,
        buyerAddress: order.buyerAddress,
        buyerStateCode: order.placeOfSupplyStateCode,
        sacCode: supplier.sacCode,
        description: `${order.course.title}. Online course access for ${order.course.validityDays} days${access}.`,
        listPricePaise: order.listPricePaise,
        discountPaise: order.discountPaise,
        taxablePaise: order.taxablePaise,
        gstRateBps: order.gstRateBps,
        cgstPaise: order.cgstPaise,
        sgstPaise: order.sgstPaise,
        igstPaise: order.igstPaise,
        totalPaise: order.totalPaise,
      },
    });
  }

  /** Credit note for a processed refund, split from what the invoice still carries. */
  async issueCreditNote(
    tx: Prisma.TransactionClient,
    refundId: string,
    supplier: Supplier,
    issuedAt: Date,
  ): Promise<CreditNote | null> {
    const refund = await tx.refund.findUniqueOrThrow({
      where: { id: refundId },
      include: { order: { include: { invoice: { include: { creditNotes: true } } } } },
    });
    const invoice = refund.order.invoice;
    if (!invoice) return null;
    const remaining = remainingOnInvoice(invoice, invoice.creditNotes);
    const amounts = creditNoteAmounts(
      remaining,
      refund.amountPaise,
      invoice.gstRateBps,
      refund.order.taxMode,
    );
    const fy = financialYear(issuedAt);
    const number = documentNumber('CREDIT_NOTE', fy, await nextInSeries(tx, 'CREDIT_NOTE', fy));
    return tx.creditNote.create({
      data: {
        invoiceId: invoice.id,
        refundId: refund.id,
        creditNoteNumber: number,
        financialYear: fy,
        issuedAt,
        isSpecimen: !supplier.ready,
        reason: refund.reason,
        ...amounts,
      },
    });
  }

  // -------------------------------------------------------------------------
  // PDF and email (after the transaction)
  // -------------------------------------------------------------------------

  /** Renders, stores and emails the document. Safe to call more than once. */
  async dispatch(job: DocumentJob): Promise<void> {
    if (this.queue) {
      await this.queue.add(job.kind, job, {
        jobId: `${job.kind}-${job.id}`,
        attempts: 6,
        backoff: { type: 'exponential', delay: 15_000 },
        removeOnComplete: 1000,
        removeOnFail: 5000,
      });
      return;
    }
    try {
      await this.process(job);
    } catch (error) {
      // Inline mode: the invoice exists either way; the PDF is rendered again on first download.
      this.logger.error(`${job.kind} ${job.id}: ${error instanceof Error ? error.message : error}`);
    }
  }

  private async process(job: DocumentJob): Promise<void> {
    if (job.kind === 'invoice') {
      const invoice = await this.prisma.invoice.findUniqueOrThrow({ where: { id: job.id } });
      if (!invoice.emailedAt) await this.emailInvoice(job.id);
    } else {
      const note = await this.prisma.creditNote.findUniqueOrThrow({ where: { id: job.id } });
      if (!note.emailedAt) await this.emailCreditNote(job.id);
    }
  }

  /** Storage key of the invoice PDF, rendering it first if needed. */
  async invoicePdfKey(invoiceId: string): Promise<{ key: string; filename: string }> {
    const invoice = await this.prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
      include: { order: { include: { coupon: true, payments: true } } },
    });
    const filename = fileName(invoice.invoiceNumber);
    if (invoice.pdfKey) return { key: invoice.pdfKey, filename };

    const paid = invoice.order.payments.find(
      (p) => p.status === 'CAPTURED' || p.status === 'REFUNDED',
    );
    const data: TaxDocumentData = {
      kind: 'INVOICE',
      number: invoice.invoiceNumber,
      issuedAt: invoice.issuedAt,
      specimen: invoice.isSpecimen,
      supplier: {
        legalName: invoice.supplierLegalName,
        gstin: invoice.supplierGstin,
        address: invoice.supplierAddress,
        stateCode: invoice.supplierStateCode === '00' ? '' : invoice.supplierStateCode,
      },
      buyer: {
        name: invoice.buyerName,
        email: invoice.buyerEmail,
        gstin: invoice.buyerGstin,
        address: invoice.buyerAddress,
        stateCode: invoice.buyerStateCode,
      },
      placeOfSupply: invoice.buyerStateCode,
      sacCode: invoice.sacCode,
      description: invoice.description,
      orderReference: invoice.order.reference,
      payment: paid
        ? { id: paid.razorpayPaymentId, paidAt: paid.capturedAt ?? paid.createdAt }
        : null,
      listPricePaise: invoice.listPricePaise,
      discountPaise: invoice.discountPaise,
      couponCode: invoice.order.coupon?.code ?? null,
      taxablePaise: invoice.taxablePaise,
      gstRateBps: invoice.gstRateBps,
      cgstPaise: invoice.cgstPaise,
      sgstPaise: invoice.sgstPaise,
      igstPaise: invoice.igstPaise,
      totalPaise: invoice.totalPaise,
    };
    const key = `invoices/${invoice.financialYear}/${filename}`;
    await this.storage.put(key, Buffer.from(await renderTaxDocument(data)), 'application/pdf');
    await this.prisma.invoice.update({ where: { id: invoice.id }, data: { pdfKey: key } });
    return { key, filename };
  }

  async creditNotePdfKey(creditNoteId: string): Promise<{ key: string; filename: string }> {
    const note = await this.prisma.creditNote.findUniqueOrThrow({
      where: { id: creditNoteId },
      include: { invoice: { include: { order: { include: { payments: true } } } } },
    });
    const filename = fileName(note.creditNoteNumber);
    if (note.pdfKey) return { key: note.pdfKey, filename };
    const inv = note.invoice;
    const paid = inv.order.payments.find((p) => p.capturedAt);
    const data: TaxDocumentData = {
      kind: 'CREDIT_NOTE',
      number: note.creditNoteNumber,
      issuedAt: note.issuedAt,
      specimen: note.isSpecimen,
      supplier: {
        legalName: inv.supplierLegalName,
        gstin: inv.supplierGstin,
        address: inv.supplierAddress,
        stateCode: inv.supplierStateCode === '00' ? '' : inv.supplierStateCode,
      },
      buyer: {
        name: inv.buyerName,
        email: inv.buyerEmail,
        gstin: inv.buyerGstin,
        address: inv.buyerAddress,
        stateCode: inv.buyerStateCode,
      },
      placeOfSupply: inv.buyerStateCode,
      sacCode: inv.sacCode,
      description: inv.description,
      orderReference: inv.order.reference,
      payment: paid ? { id: paid.razorpayPaymentId, paidAt: paid.capturedAt! } : null,
      listPricePaise: note.totalPaise,
      discountPaise: 0,
      couponCode: null,
      taxablePaise: note.taxablePaise,
      gstRateBps: inv.gstRateBps,
      cgstPaise: note.cgstPaise,
      sgstPaise: note.sgstPaise,
      igstPaise: note.igstPaise,
      totalPaise: note.totalPaise,
      against: { invoiceNumber: inv.invoiceNumber, invoiceDate: inv.issuedAt },
      reason: note.reason,
    };
    const key = `credit-notes/${note.financialYear}/${filename}`;
    await this.storage.put(key, Buffer.from(await renderTaxDocument(data)), 'application/pdf');
    await this.prisma.creditNote.update({ where: { id: note.id }, data: { pdfKey: key } });
    return { key, filename };
  }

  /** Sends (or re-sends, from ADMIN) the receipt with the invoice attached. */
  async emailInvoice(invoiceId: string): Promise<void> {
    const { key, filename } = await this.invoicePdfKey(invoiceId);
    const invoice = await this.prisma.invoice.findUniqueOrThrow({
      where: { id: invoiceId },
      include: { order: { include: { user: true, course: true, entitlement: true } } },
    });
    const { order } = invoice;
    await this.email.send(
      order.user.email,
      'payment-receipt',
      {
        fullName: order.user.fullName,
        courseTitle: order.course.title,
        amount: formatInr(invoice.totalPaise),
        invoiceNumber: invoice.invoiceNumber,
        orderReference: order.reference,
        validUntil: order.entitlement?.validUntil ?? new Date(),
        free: invoice.totalPaise === 0,
        courseUrl: `${this.env.LEARN_URL}/courses/${order.course.slug}`,
      },
      { attachments: [{ filename, contentType: 'application/pdf', storageKey: key }] },
    );
    await this.prisma.invoice.update({ where: { id: invoiceId }, data: { emailedAt: new Date() } });
  }

  async emailCreditNote(creditNoteId: string): Promise<void> {
    const { key, filename } = await this.creditNotePdfKey(creditNoteId);
    const note = await this.prisma.creditNote.findUniqueOrThrow({
      where: { id: creditNoteId },
      include: {
        refund: true,
        invoice: { include: { order: { include: { user: true, course: true } } } },
      },
    });
    const { order } = note.invoice;
    await this.email.send(
      order.user.email,
      'refund-processed',
      {
        fullName: order.user.fullName,
        courseTitle: order.course.title,
        amount: formatInr(note.totalPaise),
        creditNoteNumber: note.creditNoteNumber,
        invoiceNumber: note.invoice.invoiceNumber,
        accessEnded: note.refund.revokedAccess,
      },
      { attachments: [{ filename, contentType: 'application/pdf', storageKey: key }] },
    );
    await this.prisma.creditNote.update({
      where: { id: creditNoteId },
      data: { emailedAt: new Date() },
    });
  }
}

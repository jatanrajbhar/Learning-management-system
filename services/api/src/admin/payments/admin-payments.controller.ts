import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Prisma } from '@codeforge/db';
import {
  adminOrdersQuerySchema,
  gstStateName,
  refundInputSchema,
  type RefundData,
} from '@codeforge/validation';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { AdminAuthGuard, RequirePermissions } from '../../admin-auth/admin-auth.guard.js';
import { ApiError } from '../../common/api-error.js';
import { csvCell } from '../../common/csv.js';
import { CurrentAdmin, type AdminAuth } from '../../common/request-context.js';
import { ZodPipe } from '../../common/zod.pipe.js';
import { BillingDocumentsService } from '../../commerce/billing-documents.service.js';
import { pdfResponse } from '../../commerce/pdf-response.js';
import { PaymentsService } from '../../commerce/payments.service.js';
import { PrismaService } from '../../database/prisma.service.js';
import { StorageService } from '../../storage/storage.service.js';
import { AuditService } from '../audit.service.js';
import { uuidParam } from '../common/params.js';

const PAGE_SIZE = 50;
const EXPORT_LIMIT = 10_000;
type OrdersQuery = z.output<typeof adminOrdersQuerySchema>;

/** IST calendar day → UTC instant. */
const istDayStart = (day: string) => new Date(`${day}T00:00:00+05:30`);

function whereFor(q: OrdersQuery): Prisma.OrderWhereInput {
  const and: Prisma.OrderWhereInput[] = [];
  if (q.status) and.push({ status: q.status });
  if (q.courseId) and.push({ courseId: q.courseId });
  if (q.from) and.push({ createdAt: { gte: istDayStart(q.from) } });
  if (q.to) and.push({ createdAt: { lt: new Date(istDayStart(q.to).getTime() + 86_400_000) } });
  if (q.q) {
    const term = q.q;
    and.push({
      OR: [
        { reference: { contains: term, mode: 'insensitive' } },
        { razorpayOrderId: term },
        { user: { email: { contains: term, mode: 'insensitive' } } },
        { user: { fullName: { contains: term, mode: 'insensitive' } } },
        { invoice: { invoiceNumber: { contains: term, mode: 'insensitive' } } },
        { payments: { some: { razorpayPaymentId: term } } },
      ],
    });
  }
  return and.length ? { AND: and } : {};
}

const rupees = (paise: number) => (paise / 100).toFixed(2);

/** Payments, invoices and refunds (SPEC §3). */
@Controller('admin')
@UseGuards(AdminAuthGuard)
export class AdminPaymentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly documents: BillingDocumentsService,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
  ) {}

  @Get('orders')
  @RequirePermissions('payments.read')
  async list(@Query(new ZodPipe(adminOrdersQuerySchema)) q: OrdersQuery) {
    const where = whereFor(q);
    const [orders, total, paid, courses] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        include: {
          user: { select: { fullName: true, email: true } },
          course: { select: { title: true } },
          coupon: { select: { code: true } },
          invoice: { select: { id: true, invoiceNumber: true } },
          refunds: { where: { status: { not: 'FAILED' } }, select: { amountPaise: true } },
        },
      }),
      this.prisma.order.count({ where }),
      this.prisma.order.aggregate({
        where: { AND: [where, { paidAt: { not: null } }] },
        _sum: { totalPaise: true },
        _count: true,
      }),
      this.prisma.course.findMany({
        select: { id: true, title: true },
        orderBy: { position: 'asc' },
      }),
    ]);
    const refunded = await this.prisma.refund.aggregate({
      where: { status: 'PROCESSED', order: where },
      _sum: { amountPaise: true },
    });
    return {
      orders: orders.map((o) => ({
        id: o.id,
        reference: o.reference,
        status: o.status,
        createdAt: o.createdAt,
        paidAt: o.paidAt,
        student: o.user,
        course: o.course.title,
        couponCode: o.coupon?.code ?? null,
        totalPaise: o.totalPaise,
        refundedPaise: o.refunds.reduce((s, r) => s + r.amountPaise, 0),
        invoice: o.invoice,
      })),
      total,
      pageSize: PAGE_SIZE,
      summary: {
        paidCount: paid._count,
        paidPaise: paid._sum.totalPaise ?? 0,
        refundedPaise: refunded._sum.amountPaise ?? 0,
      },
      courses,
    };
  }

  @Get('orders/export')
  @RequirePermissions('payments.read')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Cache-Control', 'private, no-store')
  async export(
    @Query(new ZodPipe(adminOrdersQuerySchema)) q: OrdersQuery,
    @Res({ passthrough: true }) res: Response,
  ) {
    const orders = await this.prisma.order.findMany({
      where: whereFor(q),
      orderBy: { createdAt: 'asc' },
      take: EXPORT_LIMIT,
      include: {
        user: { select: { fullName: true, email: true } },
        course: { select: { title: true } },
        coupon: { select: { code: true } },
        invoice: { select: { invoiceNumber: true, issuedAt: true } },
        payments: {
          where: { status: { in: ['CAPTURED', 'REFUNDED'] } },
          select: { razorpayPaymentId: true },
        },
        refunds: { where: { status: 'PROCESSED' }, select: { amountPaise: true } },
      },
    });
    const header = [
      'Order',
      'Created (IST)',
      'Paid (IST)',
      'Status',
      'Student',
      'Email',
      'Course',
      'Coupon',
      'Place of supply',
      'Billed to',
      'Buyer GSTIN',
      'List price',
      'Discount',
      'Taxable value',
      'CGST',
      'SGST',
      'IGST',
      'Total',
      'Refunded',
      'Invoice',
      'Razorpay payment',
    ];
    const ist = (d: Date | null) =>
      d ? new Date(d.getTime() + 19_800_000).toISOString().replace('T', ' ').slice(0, 16) : '';
    const lines = orders.map((o) =>
      [
        o.reference,
        ist(o.createdAt),
        ist(o.paidAt),
        o.status,
        o.user.fullName,
        o.user.email,
        o.course.title,
        o.coupon?.code ?? '',
        `${o.placeOfSupplyStateCode} ${gstStateName(o.placeOfSupplyStateCode) ?? ''}`.trim(),
        o.buyerLegalName ?? '',
        o.buyerGstin ?? '',
        rupees(o.listPricePaise),
        rupees(o.discountPaise),
        rupees(o.taxablePaise),
        rupees(o.cgstPaise),
        rupees(o.sgstPaise),
        rupees(o.igstPaise),
        rupees(o.totalPaise),
        rupees(o.refunds.reduce((s, r) => s + r.amountPaise, 0)),
        o.invoice?.invoiceNumber ?? '',
        o.payments.map((p) => p.razorpayPaymentId).join(' '),
      ]
        .map(csvCell)
        .join(','),
    );
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Disposition', `attachment; filename="orders-${stamp}.csv"`);
    // Byte-order mark so spreadsheet programs read ₹ and names correctly.
    const BOM = String.fromCharCode(0xfeff);
    return `${BOM}${[header.map(csvCell).join(','), ...lines].join('\r\n')}\r\n`;
  }

  @Get('orders/:id')
  @RequirePermissions('payments.read')
  async detail(@Param('id', uuidParam) id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, fullName: true, email: true, mobile: true, stateCode: true } },
        course: { select: { id: true, title: true, slug: true, validityDays: true } },
        coupon: { select: { code: true, type: true, value: true } },
        payments: { orderBy: { createdAt: 'asc' }, omit: { raw: true } },
        entitlement: true,
        invoice: { include: { creditNotes: { orderBy: { issuedAt: 'asc' } } } },
        refunds: {
          orderBy: { createdAt: 'asc' },
          include: {
            createdBy: { select: { fullName: true } },
            creditNote: { select: { id: true, creditNoteNumber: true } },
          },
        },
      },
    });
    if (!order) throw new ApiError(404, 'not_found', 'That order was not found.');
    const committed = order.refunds
      .filter((r) => r.status !== 'FAILED')
      .reduce((s, r) => s + r.amountPaise, 0);
    const refundable =
      order.status === 'PAID' || order.status === 'PARTIALLY_REFUNDED'
        ? order.totalPaise - committed
        : 0;
    return {
      ...order,
      refundablePaise: refundable,
      canRefundViaRazorpay: order.payments.some((p) => p.status === 'CAPTURED'),
      daysSincePayment: order.paidAt
        ? Math.floor((Date.now() - order.paidAt.getTime()) / 86_400_000)
        : null,
    };
  }

  @Post('orders/:id/refunds')
  @RequirePermissions('payments.refund')
  @HttpCode(201)
  async refund(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(refundInputSchema)) body: RefundData,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const result = await this.payments.refund(auth.admin.id, id, body);
    await this.audit.record(auth, req, {
      action: 'order.refund',
      entityType: 'Order',
      entityId: id,
      after: { refundId: result.refundId, status: result.status, ...body },
    });
    return result;
  }

  @Post('invoices/:id/resend')
  @RequirePermissions('payments.read')
  @HttpCode(200)
  async resend(
    @Param('id', uuidParam) id: string,
    @CurrentAdmin() auth: AdminAuth,
    @Req() req: Request,
  ) {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      select: { invoiceNumber: true },
    });
    if (!invoice) throw new ApiError(404, 'not_found', 'That invoice was not found.');
    await this.documents.emailInvoice(id);
    await this.audit.record(auth, req, {
      action: 'invoice.resend',
      entityType: 'Invoice',
      entityId: id,
      after: { invoiceNumber: invoice.invoiceNumber },
    });
    return { sent: true };
  }

  @Get('invoices/:id/pdf')
  @RequirePermissions('payments.read')
  async invoicePdf(@Param('id', uuidParam) id: string, @Res({ passthrough: true }) res: Response) {
    if (!(await this.prisma.invoice.count({ where: { id } }))) {
      throw new ApiError(404, 'not_found', 'That invoice was not found.');
    }
    return pdfResponse(this.storage, res, await this.documents.invoicePdfKey(id), 'inline');
  }

  @Get('credit-notes/:id/pdf')
  @RequirePermissions('payments.read')
  async creditNotePdf(
    @Param('id', uuidParam) id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!(await this.prisma.creditNote.count({ where: { id } }))) {
      throw new ApiError(404, 'not_found', 'That credit note was not found.');
    }
    return pdfResponse(this.storage, res, await this.documents.creditNotePdfKey(id), 'inline');
  }
}

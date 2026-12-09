import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
  type RawBodyRequest,
} from '@nestjs/common';
import { checkoutOrderSchema, checkoutQuoteSchema, simulatePaymentSchema } from '@codeforge/validation';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { uuidParam } from '../admin/common/params.js';
import { StudentAuthGuard } from '../auth/student-auth.guard.js';
import { ApiError } from '../common/api-error.js';
import { SkipCsrf } from '../common/csrf.guard.js';
import { clientInfo } from '../common/http.js';
import { CurrentStudent, type StudentAuth } from '../common/request-context.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { PrismaService } from '../database/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import { BillingDocumentsService } from './billing-documents.service.js';
import { CheckoutService } from './checkout.service.js';
import { pdfResponse } from './pdf-response.js';
import { PaymentsService } from './payments.service.js';

/** LEARN checkout (SPEC §2.13). */
@Controller('checkout')
@UseGuards(StudentAuthGuard)
export class CheckoutController {
  constructor(private readonly checkout: CheckoutService) {}

  @Post('quote')
  @HttpCode(200)
  quote(
    @Body(new ZodPipe(checkoutQuoteSchema)) body: z.output<typeof checkoutQuoteSchema>,
    @CurrentStudent() auth: StudentAuth,
  ) {
    return this.checkout.quote(auth.user, body);
  }

  @Post('orders')
  @HttpCode(201)
  create(
    @Body(new ZodPipe(checkoutOrderSchema)) body: z.output<typeof checkoutOrderSchema>,
    @CurrentStudent() auth: StudentAuth,
    @Req() req: Request,
  ) {
    return this.checkout.createOrder(auth.user, body, clientInfo(req));
  }

  @Get('orders/:id')
  order(@Param('id', uuidParam) id: string, @CurrentStudent() auth: StudentAuth) {
    return this.checkout.orderForStudent(auth.user, id);
  }

  /** Local development only: completes or declines the order with a signed, simulated webhook. */
  @Post('orders/:id/simulate')
  @HttpCode(200)
  simulate(
    @Param('id', uuidParam) id: string,
    @Body(new ZodPipe(simulatePaymentSchema)) body: z.output<typeof simulatePaymentSchema>,
    @CurrentStudent() auth: StudentAuth,
  ) {
    return this.checkout.simulate(auth.user, id, body.outcome);
  }
}

/** Razorpay → API. Authenticated by the HMAC signature on the exact body, not by cookies. */
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('razorpay')
  @SkipCsrf()
  @HttpCode(200)
  async razorpay(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-razorpay-signature') signature: string | undefined,
    @Headers('x-razorpay-event-id') eventId: string | undefined,
  ) {
    return { status: await this.payments.handleWebhook(req.rawBody, signature, eventId) };
  }
}

/** The student's own orders, invoices and credit notes (kept after access ends — plan decision D5). */
@Controller('me')
@UseGuards(StudentAuthGuard)
export class StudentBillingController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly documents: BillingDocumentsService,
    private readonly storage: StorageService,
  ) {}

  @Get('orders')
  async orders(@CurrentStudent() auth: StudentAuth) {
    const orders = await this.prisma.order.findMany({
      where: { userId: auth.user.id, status: { in: ['PAID', 'REFUNDED', 'PARTIALLY_REFUNDED'] } },
      orderBy: { paidAt: 'desc' },
      include: {
        course: { select: { slug: true, title: true } },
        coupon: { select: { code: true } },
        entitlement: { select: { validFrom: true, validUntil: true, revokedAt: true } },
        invoice: {
          select: {
            id: true,
            invoiceNumber: true,
            issuedAt: true,
            totalPaise: true,
            creditNotes: {
              select: { id: true, creditNoteNumber: true, issuedAt: true, totalPaise: true },
              orderBy: { issuedAt: 'asc' },
            },
          },
        },
      },
    });
    return {
      orders: orders.map((o) => ({
        id: o.id,
        reference: o.reference,
        status: o.status,
        paidAt: o.paidAt,
        totalPaise: o.totalPaise,
        discountPaise: o.discountPaise,
        couponCode: o.coupon?.code ?? null,
        course: o.course,
        access: o.entitlement,
        invoice: o.invoice
          ? {
              id: o.invoice.id,
              number: o.invoice.invoiceNumber,
              issuedAt: o.invoice.issuedAt,
              totalPaise: o.invoice.totalPaise,
            }
          : null,
        creditNotes: (o.invoice?.creditNotes ?? []).map((c) => ({
          id: c.id,
          number: c.creditNoteNumber,
          issuedAt: c.issuedAt,
          totalPaise: c.totalPaise,
        })),
      })),
    };
  }

  @Get('invoices/:id/pdf')
  async invoicePdf(
    @Param('id', uuidParam) id: string,
    @CurrentStudent() auth: StudentAuth,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owned = await this.prisma.invoice.count({
      where: { id, order: { userId: auth.user.id } },
    });
    if (!owned) throw new ApiError(404, 'not_found', 'That invoice was not found.');
    return pdfResponse(this.storage, res, await this.documents.invoicePdfKey(id));
  }

  @Get('credit-notes/:id/pdf')
  async creditNotePdf(
    @Param('id', uuidParam) id: string,
    @CurrentStudent() auth: StudentAuth,
    @Res({ passthrough: true }) res: Response,
  ) {
    const owned = await this.prisma.creditNote.count({
      where: { id, invoice: { order: { userId: auth.user.id } } },
    });
    if (!owned) throw new ApiError(404, 'not_found', 'That credit note was not found.');
    return pdfResponse(this.storage, res, await this.documents.creditNotePdfKey(id));
  }
}

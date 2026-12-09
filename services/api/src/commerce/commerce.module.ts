import { Module } from '@nestjs/common';
import type { ApiEnv } from '@codeforge/validation';
import { AuthModule } from '../auth/auth.module.js';
import { API_ENV } from '../config/env.js';
import { BillingDocumentsService } from './billing-documents.service.js';
import {
  CheckoutController,
  StudentBillingController,
  WebhooksController,
} from './checkout.controller.js';
import { CheckoutService } from './checkout.service.js';
import { CouponService } from './coupon.service.js';
import { EntitlementService } from './entitlement.service.js';
import { createPaymentGateway, PAYMENT_GATEWAY } from './payment-gateway.js';
import { PaymentsService } from './payments.service.js';

/** Checkout, Razorpay webhooks, entitlements, invoices and refunds (SPEC §2.2, §2.13). */
@Module({
  imports: [AuthModule],
  controllers: [CheckoutController, WebhooksController, StudentBillingController],
  providers: [
    {
      provide: PAYMENT_GATEWAY,
      inject: [API_ENV],
      useFactory: (env: ApiEnv) => createPaymentGateway(env),
    },
    CouponService,
    EntitlementService,
    BillingDocumentsService,
    PaymentsService,
    CheckoutService,
  ],
  exports: [
    CouponService,
    EntitlementService,
    BillingDocumentsService,
    PaymentsService,
    PAYMENT_GATEWAY,
  ],
})
export class CommerceModule {}

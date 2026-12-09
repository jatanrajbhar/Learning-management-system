import { z } from 'zod';
import { uuidSchema, rupeesToPaise } from './admin.js';
import { couponCodeSchema, gstinSchema, gstStateCodeSchema } from './common.js';

/**
 * Billing details at checkout. The state decides CGST + SGST or IGST. A business buyer may add
 * a GSTIN to claim input tax credit; the place of supply is then the GSTIN's state.
 */
const billingFields = z.object({
  stateCode: gstStateCodeSchema,
  gstin: z
    .union([z.literal(''), gstinSchema])
    .optional()
    .default(''),
  legalName: z.string().trim().max(200).optional().default(''),
  address: z.string().trim().max(400).optional().default(''),
});

type BillingFields = z.output<typeof billingFields>;
const toBilling = (b: BillingFields) =>
  b.gstin
    ? { stateCode: b.stateCode, gstin: b.gstin, legalName: b.legalName, address: b.address }
    : { stateCode: b.stateCode, gstin: null, legalName: null, address: null };

export const billingSchema = billingFields
  .superRefine((b, ctx) => {
    if (!b.gstin) return;
    if (b.legalName.length < 2) {
      ctx.addIssue({
        code: 'custom',
        path: ['legalName'],
        message: 'Enter the legal name registered with this GSTIN.',
      });
    }
    if (b.address.length < 5) {
      ctx.addIssue({ code: 'custom', path: ['address'], message: 'Enter the registered address.' });
    }
  })
  .transform(toBilling);

/** For a price quote only the state and the GSTIN matter; name and address come at payment. */
const quoteBillingSchema = billingFields.transform(toBilling);

export type BillingInput = z.input<typeof billingSchema>;
export type BillingData = z.output<typeof billingSchema>;

const optionalCoupon = z
  .union([z.literal(''), couponCodeSchema])
  .optional()
  .transform((v) => v || null);

/** Price quote at checkout: no order is created. */
export const checkoutQuoteSchema = z.object({
  courseSlug: z.string().trim().min(1).max(120),
  couponCode: optionalCoupon,
  billing: quoteBillingSchema,
});

export const checkoutOrderSchema = z.object({
  courseSlug: z.string().trim().min(1).max(120),
  couponCode: optionalCoupon,
  billing: billingSchema,
  acceptTerms: z.literal(true, {
    message: 'Please accept the Terms of Use and the Refund Policy.',
  }),
});

export type CheckoutOrderInput = z.input<typeof checkoutOrderSchema>;

/** Local development only: what the simulated Razorpay checkout should do. */
export const simulatePaymentSchema = z.object({
  outcome: z.enum(['success', 'failure']),
});

// ---------------------------------------------------------------------------
// ADMIN: payments, invoices and refunds
// ---------------------------------------------------------------------------

export const ORDER_STATUSES = [
  'CREATED',
  'PAID',
  'FAILED',
  'CANCELLED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
] as const;

export const adminOrdersQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  q: z.string().trim().max(120).optional(),
  courseId: uuidSchema.optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export const refundInputSchema = z.object({
  amountRupees: rupeesToPaise.pipe(z.number().int().min(1, 'Enter the amount to refund.')),
  reason: z.string().trim().min(5, 'Give the reason (it is printed on the credit note).').max(300),
  /** Whether access ends with this refund. */
  revokeAccess: z.boolean(),
  /**
   * "razorpay": refund the payment through Razorpay (the credit note is issued when Razorpay
   * confirms). "manual": the money was returned another way; the credit note is issued now.
   */
  method: z.enum(['razorpay', 'manual']),
});

export type RefundInput = z.input<typeof refundInputSchema>;
export type RefundData = z.output<typeof refundInputSchema>;

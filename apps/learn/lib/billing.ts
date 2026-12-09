import type { PriceBreakup } from '@codeforge/validation';

/** POST /checkout/quote */
export interface Quote {
  course: { id: string; slug: string; title: string; validityDays: number };
  price: PriceBreakup;
  coupon:
    | { valid: true; code: string; description: string | null }
    | { valid: false; code: string; message: string }
    | null;
  placeOfSupply: string;
  currentAccessUntil: string | null;
  canPurchase: boolean;
  checkoutOpen: boolean;
  emailVerified: boolean;
}

/** GET /checkout/orders/:id and POST /checkout/orders */
export interface OrderView {
  id: string;
  reference: string;
  status: 'CREATED' | 'PAID' | 'FAILED' | 'CANCELLED' | 'REFUNDED' | 'PARTIALLY_REFUNDED';
  totalPaise: number;
  course: { slug: string; title: string };
  invoice: { id: string; invoiceNumber: string } | null;
  accessUntil: string | null;
  lastFailure: { message: string; at: string } | null;
  payment: {
    provider: 'razorpay' | 'fake';
    simulated: boolean;
    keyId: string | null;
    razorpayOrderId: string;
    amountPaise: number;
    currency: 'INR';
    name: string;
    description: string;
    prefill: { name: string; email: string; contact: string };
  } | null;
}

/** GET /learn/courses and /learn/courses/:slug */
export interface AccessState {
  active: boolean;
  validUntil: string | null;
  canRenew: boolean;
}

export const longDate = (value: string | Date) =>
  new Intl.DateTimeFormat('en-IN', { dateStyle: 'long', timeZone: 'Asia/Kolkata' }).format(
    new Date(value),
  );

export const shortDate = (value: string | Date) =>
  new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(
    new Date(value),
  );

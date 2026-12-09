import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { ApiEnv } from '@codeforge/validation';

/** What checkout and refunds need from a payment provider. */
export interface PaymentGateway {
  readonly name: 'razorpay' | 'fake';
  /** Public key for Razorpay Checkout in the browser (null for the fake gateway). */
  readonly keyId: string | null;
  createOrder(input: {
    amountPaise: number;
    receipt: string;
    notes: Record<string, string>;
  }): Promise<{ id: string }>;
  refund(input: {
    paymentId: string;
    amountPaise: number;
    notes: Record<string, string>;
  }): Promise<{ id: string; status: 'pending' | 'processed' | 'failed' }>;
}

export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY');

/** Razorpay REST API (https://razorpay.com/docs/api/). Amounts are in paise. */
export class RazorpayGateway implements PaymentGateway {
  readonly name = 'razorpay' as const;
  private readonly auth: string;

  constructor(
    readonly keyId: string,
    keySecret: string,
    private readonly baseUrl = 'https://api.razorpay.com/v1',
  ) {
    this.auth = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
  }

  private async call<T>(path: string, body: object): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { authorization: this.auth, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as T & { error?: { description?: string } };
    if (!res.ok) {
      throw new Error(
        `Razorpay ${path} failed (${res.status}): ${json.error?.description ?? 'no detail'}`,
      );
    }
    return json;
  }

  async createOrder(input: {
    amountPaise: number;
    receipt: string;
    notes: Record<string, string>;
  }) {
    const order = await this.call<{ id: string }>('/orders', {
      amount: input.amountPaise,
      currency: 'INR',
      receipt: input.receipt,
      notes: input.notes,
    });
    return { id: order.id };
  }

  async refund(input: { paymentId: string; amountPaise: number; notes: Record<string, string> }) {
    const refund = await this.call<{ id: string; status: 'pending' | 'processed' | 'failed' }>(
      `/payments/${encodeURIComponent(input.paymentId)}/refund`,
      { amount: input.amountPaise, speed: 'normal', notes: input.notes },
    );
    return { id: refund.id, status: refund.status };
  }
}

/**
 * Local development and tests: no money moves. Payments are completed by a signed, simulated
 * webhook (see CheckoutService.simulate), so the real verification path is always exercised.
 */
export class FakeGateway implements PaymentGateway {
  readonly name = 'fake' as const;
  readonly keyId = null;

  async createOrder() {
    return { id: `order_fake_${randomBytes(9).toString('base64url')}` };
  }

  async refund() {
    return { id: `rfnd_fake_${randomBytes(9).toString('base64url')}`, status: 'pending' as const };
  }
}

export function createPaymentGateway(env: ApiEnv): PaymentGateway {
  if (env.PAYMENT_PROVIDER === 'razorpay') {
    return new RazorpayGateway(env.RAZORPAY_KEY_ID!, env.RAZORPAY_KEY_SECRET!);
  }
  return new FakeGateway();
}

/** Razorpay signs the exact webhook body with HMAC-SHA256 (hex) using the webhook secret. */
export function signWebhookBody(secret: string, body: Buffer | string): string {
  return createHmac('sha256', secret).update(body).digest('hex');
}

export function isValidWebhookSignature(
  secret: string,
  body: Buffer,
  signature: string | undefined,
): boolean {
  if (!signature || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  const expected = Buffer.from(signWebhookBody(secret, body), 'hex');
  const given = Buffer.from(signature, 'hex');
  return expected.length === given.length && timingSafeEqual(expected, given);
}

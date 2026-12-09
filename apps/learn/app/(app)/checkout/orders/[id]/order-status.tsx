'use client';

import { Alert, Button } from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import { formatInr } from '@codeforge/validation';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { longDate, type OrderView } from '@/lib/billing';

const POLL_MS = 2000;
const GIVE_UP_MS = 90_000;

/**
 * Shown after Razorpay closes. Access is granted only when the API has received Razorpay's
 * signed webhook, so this page asks the API until the order is paid (usually a few seconds).
 */
export function OrderStatus({ initial }: { initial: OrderView }) {
  const [order, setOrder] = useState(initial);
  const [waitedTooLong, setWaitedTooLong] = useState(false);

  useEffect(() => {
    if (order.status !== 'CREATED') return;
    const started = Date.now();
    const timer = setInterval(async () => {
      try {
        const next = await api<OrderView>(`/checkout/orders/${order.id}`);
        setOrder(next);
        if (next.status !== 'CREATED') clearInterval(timer);
      } catch {
        // Keep trying: a dropped request is not a failed payment.
      }
      if (Date.now() - started > GIVE_UP_MS) {
        clearInterval(timer);
        setWaitedTooLong(true);
      }
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [order.id, order.status]);

  const amount = formatInr(order.totalPaise, { showPaise: true });

  if (order.status === 'PAID') {
    return (
      <div className="flex max-w-2xl flex-col gap-8">
        <div className="flex flex-col gap-3">
          <p className="eyebrow">Order {order.reference}</p>
          <h1 className="text-2xl md:text-3xl">
            {order.totalPaise === 0 ? 'Your access is confirmed' : 'Payment received — thank you'}
          </h1>
          <p className="max-w-reading text-ink-muted">
            {order.course.title}
            {order.accessUntil ? `: your access runs until ${longDate(order.accessUntil)}.` : '.'}
          </p>
        </div>
        <dl className="grid max-w-md grid-cols-[auto_1fr] gap-x-8 gap-y-2 border-y border-rule py-4 text-sm">
          <dt className="text-ink-muted">Amount</dt>
          <dd className="figures text-right">{amount}</dd>
          {order.invoice ? (
            <>
              <dt className="text-ink-muted">Invoice</dt>
              <dd className="figures text-right">{order.invoice.invoiceNumber}</dd>
            </>
          ) : null}
        </dl>
        <p className="text-sm text-ink-muted">The invoice has also been emailed to you.</p>
        <div className="flex flex-wrap gap-3">
          <Button asChild>
            <Link href={`/courses/${order.course.slug}`}>Open the course</Link>
          </Button>
          {order.invoice ? (
            <Button asChild variant="secondary">
              <a href={`/api/me/invoices/${order.invoice.id}/pdf`}>Download invoice (PDF)</a>
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  if (order.status === 'CREATED') {
    return (
      <div className="flex max-w-2xl flex-col gap-6">
        <p className="eyebrow">Order {order.reference}</p>
        <h1 className="text-3xl">
          {waitedTooLong ? 'Still waiting for confirmation' : 'Confirming your payment…'}
        </h1>
        <div role="status" aria-live="polite" className="flex flex-col gap-4">
          {order.lastFailure ? (
            <Alert tone="error" title="The last payment attempt did not go through">
              {order.lastFailure.message} No money has been taken for it.
            </Alert>
          ) : null}
          {waitedTooLong ? (
            <Alert tone="info">
              Razorpay has not confirmed this payment yet. If money has left your account, you do
              not need to pay again: access is granted and the invoice emailed as soon as the
              confirmation arrives. Write to us with order {order.reference} if it does not arrive
              within an hour.
            </Alert>
          ) : (
            <p className="text-ink-muted">
              {amount} for {order.course.title}. This usually takes a few seconds; please keep this
              page open.
            </p>
          )}
        </div>
        <Button asChild variant="secondary" className="self-start">
          <Link href={`/checkout?course=${order.course.slug}`}>Back to checkout</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex max-w-2xl flex-col gap-6">
      <p className="eyebrow">Order {order.reference}</p>
      <h1 className="text-3xl">
        {order.status === 'REFUNDED' || order.status === 'PARTIALLY_REFUNDED'
          ? 'This order was refunded'
          : 'This order is closed'}
      </h1>
      <p className="text-ink-muted">See Orders and invoices for the documents.</p>
      <Button asChild variant="secondary" className="self-start">
        <Link href="/account/orders">Orders and invoices</Link>
      </Button>
    </div>
  );
}

import {
  Badge,
  Button,
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@codeforge/ui';
import { formatInr } from '@codeforge/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { shortDate } from '@/lib/billing';
import { serverJson } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Orders and invoices' };

interface Doc {
  id: string;
  number: string;
  issuedAt: string;
  totalPaise: number;
}
interface StudentOrder {
  id: string;
  reference: string;
  status: 'PAID' | 'REFUNDED' | 'PARTIALLY_REFUNDED';
  paidAt: string;
  totalPaise: number;
  couponCode: string | null;
  course: { slug: string; title: string };
  access: { validFrom: string; validUntil: string; revokedAt: string | null } | null;
  invoice: Doc | null;
  creditNotes: Doc[];
}

const STATUS: Record<
  StudentOrder['status'],
  { label: string; tone: 'success' | 'neutral' | 'warning' }
> = {
  PAID: { label: 'Paid', tone: 'success' },
  PARTIALLY_REFUNDED: { label: 'Partly refunded', tone: 'warning' },
  REFUNDED: { label: 'Refunded', tone: 'neutral' },
};

const money = (paise: number) => formatInr(paise, { showPaise: true });

/** Invoices and credit notes stay available after access ends (plan decision D5). */
export default async function OrdersPage() {
  const data = await serverJson<{ orders: StudentOrder[] }>('/me/orders');
  const orders = data?.orders ?? [];

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <p className="eyebrow">Account</p>
        <h1 className="text-2xl md:text-3xl">Orders and invoices</h1>
        <p className="max-w-reading text-ink-muted">
          GST invoices for every purchase, and credit notes for any refund. They remain here after
          your access ends.
        </p>
      </div>
      {orders.length === 0 ? (
        <EmptyState
          title="No orders yet"
          description="Your invoices appear here after your first purchase."
          action={
            <Button asChild variant="secondary">
              <Link href="/courses">See courses</Link>
            </Button>
          }
        />
      ) : (
        <>
          {/* Phones: one block per order, so the documents are never scrolled off-screen. */}
          <ul className="flex flex-col divide-y divide-rule rounded-md border border-rule bg-surface md:hidden">
            {orders.map((o) => (
              <li key={o.id} className="flex flex-col gap-2 p-4">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-medium">{o.course.title}</span>
                  <span className="figures shrink-0">{money(o.totalPaise)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-ink-subtle">
                  <span>{shortDate(o.paidAt)}</span>
                  <span className="figures">{o.reference}</span>
                  <Badge tone={STATUS[o.status].tone}>{STATUS[o.status].label}</Badge>
                </div>
                <Documents order={o} />
              </li>
            ))}
          </ul>
          <div className="hidden rounded-md border border-rule bg-surface px-5 pb-1 pt-2 md:block">
            <Table label="Orders">
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Course</TableHead>
                  <TableHead numeric>Amount</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Documents</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orders.map((o) => (
                  <TableRow key={o.id}>
                    <TableCell className="whitespace-nowrap">
                      {shortDate(o.paidAt)}
                      <span className="figures block text-xs text-ink-subtle">{o.reference}</span>
                    </TableCell>
                    <TableCell>
                      {o.course.title}
                      {o.access ? (
                        <span className="block text-xs text-ink-subtle">
                          {o.access.revokedAt
                            ? `Access ended ${shortDate(o.access.revokedAt)}`
                            : `Access ${shortDate(o.access.validFrom)} – ${shortDate(o.access.validUntil)}`}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell numeric>
                      {money(o.totalPaise)}
                      {o.couponCode ? (
                        <span className="block text-xs text-ink-subtle">{o.couponCode}</span>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      <Badge tone={STATUS[o.status].tone}>{STATUS[o.status].label}</Badge>
                    </TableCell>
                    <TableCell>
                      <Documents order={o} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}

function Documents({ order }: { order: StudentOrder }) {
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {order.invoice ? (
        <li>
          <a
            className="text-primary underline-offset-2 hover:underline"
            href={`/api/me/invoices/${order.invoice.id}/pdf`}
          >
            Invoice <span className="figures">{order.invoice.number}</span>
          </a>
        </li>
      ) : null}
      {order.creditNotes.map((c) => (
        <li key={c.id}>
          <a
            className="text-primary underline-offset-2 hover:underline"
            href={`/api/me/credit-notes/${c.id}/pdf`}
          >
            Credit note <span className="figures">{c.number}</span>
          </a>
          <span className="text-ink-subtle"> · {money(c.totalPaise)}</span>
        </li>
      ))}
    </ul>
  );
}

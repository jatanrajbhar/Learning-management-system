'use client';

import {
  Button,
  EmptyState,
  Field,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@codeforge/ui';
import Link from 'next/link';
import { useState } from 'react';
import { PageTitle } from '@/components/admin-shell';
import { LoadError, Loading, StatusBadge } from '@/components/common';
import { fmtDate, rupees } from '@/lib/can';
import { useApi } from '@/lib/query';

interface OrderRow {
  id: string;
  reference: string;
  status: string;
  createdAt: string;
  paidAt: string | null;
  student: { fullName: string; email: string };
  course: string;
  couponCode: string | null;
  totalPaise: number;
  refundedPaise: number;
  invoice: { id: string; invoiceNumber: string } | null;
}
interface ListResponse {
  orders: OrderRow[];
  total: number;
  pageSize: number;
  summary: { paidCount: number; paidPaise: number; refundedPaise: number };
  courses: { id: string; title: string }[];
}

const ANY = 'any';
const STATUS_OPTIONS = [
  { value: ANY, label: 'Any status' },
  { value: 'PAID', label: 'Paid' },
  { value: 'CREATED', label: 'Awaiting payment' },
  { value: 'PARTIALLY_REFUNDED', label: 'Partly refunded' },
  { value: 'REFUNDED', label: 'Refunded' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export default function PaymentsPage() {
  const [status, setStatus] = useState('PAID');
  const [courseId, setCourseId] = useState(ANY);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const filters = new URLSearchParams({
    ...(status !== ANY ? { status } : {}),
    ...(courseId !== ANY ? { courseId } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(search ? { q: search } : {}),
  });
  const { data, error, isLoading } = useApi<ListResponse>(
    `/admin/orders?${filters.toString()}&page=${page}`,
  );
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const reset =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(1);
    };

  return (
    <>
      <PageTitle
        eyebrow="Sales"
        title="Payments and invoices"
        actions={
          <Button asChild variant="secondary">
            <a href={`/api/admin/orders/export?${filters.toString()}`}>Export CSV</a>
          </Button>
        }
      >
        Orders are paid only when Razorpay&apos;s signed webhook confirms the payment. Amounts
        include GST. Dates are in Indian time.
      </PageTitle>

      <form
        className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_9rem_9rem]"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(q.trim());
          setPage(1);
        }}
      >
        <Field label="Search" hint="Order, invoice number, email, name or Razorpay id.">
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onBlur={() => reset(setSearch)(q.trim())}
          />
        </Field>
        <Field label="Status">
          <Select value={status} onValueChange={reset(setStatus)} options={STATUS_OPTIONS} />
        </Field>
        <Field label="Course">
          <Select
            value={courseId}
            onValueChange={reset(setCourseId)}
            options={[
              { value: ANY, label: 'All courses' },
              ...(data?.courses ?? []).map((c) => ({ value: c.id, label: c.title })),
            ]}
          />
        </Field>
        <Field label="From">
          <Input type="date" value={from} onChange={(e) => reset(setFrom)(e.target.value)} />
        </Field>
        <Field label="To">
          <Input type="date" value={to} onChange={(e) => reset(setTo)(e.target.value)} />
        </Field>
        <button type="submit" className="sr-only">
          Search
        </button>
      </form>

      {data ? (
        <dl className="mb-6 grid grid-cols-2 gap-px border border-rule bg-rule sm:grid-cols-3">
          {[
            ['Paid orders', String(data.summary.paidCount)],
            ['Received', rupees(data.summary.paidPaise)],
            ['Refunded', rupees(data.summary.refundedPaise)],
          ].map(([k, v]) => (
            <div key={k} className="flex flex-col gap-1 bg-surface px-4 py-3">
              <dt className="text-xs text-ink-subtle">{k}</dt>
              <dd className="figures text-lg">{v}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : !data?.orders.length ? (
        <EmptyState
          title="No orders match"
          description="Change the filters, or clear the search."
        />
      ) : (
        <>
          <Table label="Orders" density="compact">
            <TableHeader>
              <TableRow>
                <TableHead>Order</TableHead>
                <TableHead>Student</TableHead>
                <TableHead>Course</TableHead>
                <TableHead numeric>Amount</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Date</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.orders.map((o) => (
                <TableRow key={o.id}>
                  <TableCell>
                    <Link
                      href={`/payments/${o.id}`}
                      className="figures text-primary hover:underline"
                    >
                      {o.reference}
                    </Link>
                    {o.invoice ? (
                      <span className="figures block text-xs text-ink-subtle">
                        {o.invoice.invoiceNumber}
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-sm">
                    {o.student.fullName}
                    <span className="block text-xs text-ink-subtle">{o.student.email}</span>
                  </TableCell>
                  <TableCell className="max-w-56 text-sm">
                    {o.course}
                    {o.couponCode ? (
                      <span className="figures block text-xs text-ink-subtle">{o.couponCode}</span>
                    ) : null}
                  </TableCell>
                  <TableCell numeric>
                    {rupees(o.totalPaise)}
                    {o.refundedPaise ? (
                      <span className="block text-xs text-ink-subtle">
                        – {rupees(o.refundedPaise)} refunded
                      </span>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={o.status} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-sm">
                    {fmtDate(o.paidAt ?? o.createdAt)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {pages > 1 ? (
            <div className="mt-4 flex items-center gap-3 text-sm">
              <Button
                size="sm"
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Previous
              </Button>
              <span className="figures text-ink-muted">
                Page {page} of {pages}
              </span>
              <Button
                size="sm"
                variant="secondary"
                disabled={page >= pages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          ) : null}
        </>
      )}
    </>
  );
}

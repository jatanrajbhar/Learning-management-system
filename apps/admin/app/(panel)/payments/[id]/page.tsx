'use client';

import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogTrigger,
  Field,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
} from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import { gstStateName } from '@codeforge/validation';
import Link from 'next/link';
import { use, useState } from 'react';
import { useCan } from '@/components/admin-context';
import { PageTitle, Panel } from '@/components/admin-shell';
import { FormError, LoadError, Loading, serverFieldErrors, StatusBadge } from '@/components/common';
import { fmtDate, fmtDay, rupees } from '@/lib/can';
import { useAction, useApi } from '@/lib/query';

interface Detail {
  id: string;
  reference: string;
  status: string;
  createdAt: string;
  paidAt: string | null;
  listPricePaise: number;
  priceIncludesGst: boolean;
  discountPaise: number;
  taxablePaise: number;
  gstRateBps: number;
  taxMode: 'INTRA_STATE' | 'INTER_STATE';
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
  placeOfSupplyStateCode: string;
  buyerGstin: string | null;
  buyerLegalName: string | null;
  buyerAddress: string | null;
  razorpayOrderId: string | null;
  user: { id: string; fullName: string; email: string; mobile: string };
  course: { title: string; slug: string; validityDays: number };
  coupon: { code: string } | null;
  payments: {
    id: string;
    razorpayPaymentId: string;
    status: string;
    method: string | null;
    amountPaise: number;
    errorDescription: string | null;
    createdAt: string;
  }[];
  entitlement: {
    validFrom: string;
    validUntil: string;
    revokedAt: string | null;
    source: string;
  } | null;
  invoice: {
    id: string;
    invoiceNumber: string;
    issuedAt: string;
    emailedAt: string | null;
    isSpecimen: boolean;
    totalPaise: number;
    creditNotes: {
      id: string;
      creditNoteNumber: string;
      issuedAt: string;
      totalPaise: number;
      reason: string;
    }[];
  } | null;
  refunds: {
    id: string;
    amountPaise: number;
    reason: string;
    status: string;
    razorpayRefundId: string | null;
    revokedAccess: boolean;
    createdAt: string;
    createdBy: { fullName: string } | null;
    creditNote: { id: string; creditNoteNumber: string } | null;
  }[];
  refundablePaise: number;
  canRefundViaRazorpay: boolean;
  daysSincePayment: number | null;
}

const pct = (bps: number) => `${bps % 100 ? (bps / 100).toFixed(1) : bps / 100}%`;

export default function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const path = `/admin/orders/${id}`;
  const { data: o, error, isLoading } = useApi<Detail>(path);
  const canRefund = useCan('payments.refund');
  const resend = useAction(
    (invoiceId: string) => api(`/admin/invoices/${invoiceId}/resend`, { body: {} }),
    {
      invalidate: [path],
      success: 'Invoice emailed again.',
    },
  );

  if (isLoading) return <Loading />;
  if (error || !o) return <LoadError error={error} />;

  const intra = o.taxMode === 'INTRA_STATE';
  const breakup: [string, number, boolean?][] = [
    [`Course price${o.priceIncludesGst ? ' (incl. GST)' : ''}`, o.listPricePaise],
    ['Value excluding GST', o.taxablePaise + o.discountPaise],
    ...(o.discountPaise
      ? [[`Coupon ${o.coupon?.code ?? ''}`, -o.discountPaise] as [string, number]]
      : []),
    ['Taxable value', o.taxablePaise, true],
    ...(intra
      ? ([
          [`CGST @ ${pct(o.gstRateBps / 2)}`, o.cgstPaise],
          [`SGST @ ${pct(o.gstRateBps / 2)}`, o.sgstPaise],
        ] as [string, number][])
      : ([[`IGST @ ${pct(o.gstRateBps)}`, o.igstPaise]] as [string, number][])),
    ['Total', o.totalPaise, true],
  ];

  return (
    <>
      <PageTitle
        eyebrow={
          <Link href="/payments" className="hover:text-ink">
            Payments and invoices
          </Link>
        }
        title={<span className="figures text-[0.8em]">{o.reference}</span>}
        actions={canRefund && o.refundablePaise > 0 ? <RefundDialog order={o} path={path} /> : null}
      >
        <span className="flex flex-wrap items-center gap-2">
          <StatusBadge status={o.status} />
          {o.course.title} · {o.user.fullName}
          {o.paidAt ? ` · paid ${fmtDate(o.paidAt)}` : ` · created ${fmtDate(o.createdAt)}`}
        </span>
      </PageTitle>

      <div className="grid gap-10 xl:grid-cols-2">
        <Panel title="Price breakup" description="Frozen when the order was created.">
          <table className="w-full max-w-md text-sm">
            <tbody>
              {breakup.map(([label, amount, strong]) => (
                <tr key={label} className="border-b border-rule last:border-b-0">
                  <th
                    scope="row"
                    className={`py-2 text-left ${strong ? 'font-semibold' : 'font-normal text-ink-muted'}`}
                  >
                    {label}
                  </th>
                  <td className={`figures py-2 text-right ${strong ? 'font-semibold' : ''}`}>
                    {amount < 0 ? `– ${rupees(-amount)}` : rupees(amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <Panel title="Buyer">
          <dl className="grid max-w-lg grid-cols-[9rem_1fr] gap-y-2 text-sm">
            <dt className="text-ink-muted">Student</dt>
            <dd>
              {o.user.fullName}
              <span className="block text-ink-subtle">
                {o.user.email} · {o.user.mobile}
              </span>
            </dd>
            <dt className="text-ink-muted">Place of supply</dt>
            <dd>
              {gstStateName(o.placeOfSupplyStateCode)} ({o.placeOfSupplyStateCode}) —{' '}
              {intra ? 'CGST + SGST' : 'IGST'}
            </dd>
            {o.buyerGstin ? (
              <>
                <dt className="text-ink-muted">Billed to</dt>
                <dd>
                  {o.buyerLegalName}
                  <span className="figures block">{o.buyerGstin}</span>
                  <span className="block whitespace-pre-line text-ink-subtle">
                    {o.buyerAddress}
                  </span>
                </dd>
              </>
            ) : null}
            <dt className="text-ink-muted">Access</dt>
            <dd>
              {o.entitlement
                ? `${fmtDay(o.entitlement.validFrom)} – ${fmtDay(o.entitlement.validUntil)}${o.entitlement.revokedAt ? ` (ended ${fmtDay(o.entitlement.revokedAt)})` : ''}`
                : '—'}
              {o.entitlement?.source === 'COUPON_FULL' ? (
                <Badge className="ml-2">100% coupon</Badge>
              ) : null}
            </dd>
          </dl>
        </Panel>
      </div>

      <div className="mt-10 flex flex-col gap-10">
        <Panel title="Invoice and credit notes">
          {o.invoice ? (
            <div className="flex flex-col gap-4">
              {o.invoice.isSpecimen ? (
                <Alert tone="warning">
                  Issued before the company details were saved in Settings, so it is printed as a
                  specimen.
                </Alert>
              ) : null}
              <Table label="Documents" density="compact">
                <TableHeader>
                  <TableRow>
                    <TableHead>Document</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead numeric>Amount</TableHead>
                    <TableHead>
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow>
                    <TableCell>
                      Invoice <span className="figures">{o.invoice.invoiceNumber}</span>
                      <span className="block text-xs text-ink-subtle">
                        {o.invoice.emailedAt
                          ? `Emailed ${fmtDate(o.invoice.emailedAt)}`
                          : 'Not emailed yet'}
                      </span>
                    </TableCell>
                    <TableCell className="text-sm">{fmtDay(o.invoice.issuedAt)}</TableCell>
                    <TableCell numeric>{rupees(o.invoice.totalPaise)}</TableCell>
                    <TableCell className="text-right">
                      <span className="inline-flex gap-1">
                        <Button asChild size="sm" variant="ghost">
                          <a
                            href={`/api/admin/invoices/${o.invoice.id}/pdf`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            PDF
                          </a>
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={resend.isPending}
                          onClick={() => resend.mutate(o.invoice!.id)}
                        >
                          Email again
                        </Button>
                      </span>
                    </TableCell>
                  </TableRow>
                  {o.invoice.creditNotes.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell>
                        Credit note <span className="figures">{c.creditNoteNumber}</span>
                        <span className="block text-xs text-ink-subtle">{c.reason}</span>
                      </TableCell>
                      <TableCell className="text-sm">{fmtDay(c.issuedAt)}</TableCell>
                      <TableCell numeric>– {rupees(c.totalPaise)}</TableCell>
                      <TableCell className="text-right">
                        <Button asChild size="sm" variant="ghost">
                          <a
                            href={`/api/admin/credit-notes/${c.id}/pdf`}
                            target="_blank"
                            rel="noreferrer"
                          >
                            PDF
                          </a>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <p className="text-sm text-ink-subtle">No invoice: the order has not been paid.</p>
          )}
        </Panel>

        <Panel
          title="Payments"
          description={o.razorpayOrderId ? `Razorpay order ${o.razorpayOrderId}` : undefined}
        >
          {o.payments.length ? (
            <Table label="Payments" density="compact">
              <TableHeader>
                <TableRow>
                  <TableHead>Razorpay payment</TableHead>
                  <TableHead>Method</TableHead>
                  <TableHead numeric>Amount</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Date</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {o.payments.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="figures text-sm">{p.razorpayPaymentId}</TableCell>
                    <TableCell className="text-sm">{p.method ?? '—'}</TableCell>
                    <TableCell numeric>{rupees(p.amountPaise)}</TableCell>
                    <TableCell>
                      <StatusBadge status={p.status} />
                      {p.errorDescription ? (
                        <span className="block text-xs text-ink-subtle">{p.errorDescription}</span>
                      ) : null}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm">
                      {fmtDate(p.createdAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className="text-sm text-ink-subtle">
              {o.totalPaise === 0
                ? 'No payment: a 100% coupon covered the price.'
                : 'No payment attempts yet.'}
            </p>
          )}
        </Panel>

        {o.refunds.length ? (
          <Panel title="Refunds">
            <Table label="Refunds" density="compact">
              <TableHeader>
                <TableRow>
                  <TableHead numeric>Amount</TableHead>
                  <TableHead>Reason</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Recorded</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {o.refunds.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell numeric>{rupees(r.amountPaise)}</TableCell>
                    <TableCell className="max-w-80 text-sm">
                      {r.reason}
                      <span className="block text-xs text-ink-subtle">
                        {r.razorpayRefundId
                          ? `Razorpay ${r.razorpayRefundId}`
                          : 'Paid outside Razorpay'}
                        {r.revokedAccess ? ' · access ended' : ' · access kept'}
                      </span>
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={r.status} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm">
                      {fmtDate(r.createdAt)}
                      <span className="block text-xs text-ink-subtle">
                        {r.createdBy?.fullName ?? '—'}
                      </span>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>
        ) : null}
      </div>
    </>
  );
}

function RefundDialog({ order, path }: { order: Detail; path: string }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState((order.refundablePaise / 100).toFixed(2));
  const [reason, setReason] = useState('');
  const [method, setMethod] = useState<'razorpay' | 'manual'>(
    order.canRefundViaRazorpay ? 'razorpay' : 'manual',
  );
  const [revoke, setRevoke] = useState(true);
  const [errors, setErrors] = useState<{ message: string | null; fields: Record<string, string> }>({
    message: null,
    fields: {},
  });
  const refund = useAction(
    () =>
      api<{ status: string }>(`/admin/orders/${order.id}/refunds`, {
        body: { amountRupees: amount, reason, revokeAccess: revoke, method },
      }),
    {
      invalidate: [path, '/admin/orders'],
      success: (r) =>
        r.status === 'PROCESSED'
          ? 'Refund recorded and credit note issued.'
          : 'Refund sent to Razorpay; the credit note follows when it completes.',
      silentError: true,
    },
  );
  const days = order.daysSincePayment;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="secondary">Refund</Button>
      </DialogTrigger>
      <DialogContent title={`Refund ${order.reference}`} size="md">
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setErrors({ message: null, fields: {} });
            try {
              await refund.mutateAsync(undefined);
              setOpen(false);
            } catch (error) {
              setErrors(serverFieldErrors(error));
            }
          }}
        >
          <Alert tone="info">
            Refund policy: within 7 days of purchase, if no more than 10% of the course has been
            watched.
            {days !== null
              ? ` This order was paid ${days === 0 ? 'today' : `${days} day${days === 1 ? '' : 's'} ago`}.`
              : ''}
          </Alert>
          <FormError message={errors.message} />
          <Field
            label="Amount (₹)"
            hint={`Up to ${rupees(order.refundablePaise)}, including GST.`}
            error={errors.fields.amountRupees}
          >
            <Input
              mono
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="max-w-48"
            />
          </Field>
          <Field
            label="Reason"
            hint="Printed on the credit note and emailed to the student."
            error={errors.fields.reason}
          >
            <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Field label="How is the money returned?">
            <Select
              value={method}
              onValueChange={(v) => setMethod(v as 'razorpay' | 'manual')}
              options={[
                {
                  value: 'razorpay',
                  label: 'Refund the Razorpay payment',
                  disabled: !order.canRefundViaRazorpay,
                },
                { value: 'manual', label: 'Already paid back another way' },
              ]}
            />
          </Field>
          <Checkbox
            label="End the student's access"
            description="Untick for a goodwill refund where the student keeps the course."
            checked={revoke}
            onCheckedChange={(v) => setRevoke(v === true)}
          />
          <Button type="submit" loading={refund.isPending} className="self-start">
            Record refund
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

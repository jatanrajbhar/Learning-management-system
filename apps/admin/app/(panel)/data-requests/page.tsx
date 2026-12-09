'use client';

import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTrigger,
  EmptyState,
  Field,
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
import Link from 'next/link';
import { useState } from 'react';
import { PageTitle } from '@/components/admin-shell';
import { useCan } from '@/components/admin-context';
import {
  ConfirmButton,
  FormError,
  LoadError,
  Loading,
  StatusBadge,
  serverFieldErrors,
} from '@/components/common';
import { fmtDate } from '@/lib/can';
import { useAction, useApi } from '@/lib/query';

const KEY = '/admin/data-requests';

interface DataRequest {
  id: string;
  type: 'EXPORT' | 'DELETE';
  status: string;
  notes: string | null;
  requestedAt: string;
  resolvedAt: string | null;
  user: { id: string; fullName: string; email: string; status: string };
  resolvedBy: { fullName: string } | null;
}

const TYPE = { EXPORT: 'Download my data', DELETE: 'Delete my account' } as const;

/** The DPDP queue (SPEC §4): exports and account deletions asked for by students. */
export default function DataRequestsPage() {
  const [status, setStatus] = useState('open');
  const canWrite = useCan('students.write');
  const { data, error, isLoading } = useApi<{
    requests: DataRequest[];
    counts: Record<string, number>;
  }>(`${KEY}?status=${status}`);
  const complete = useAction(
    (id: string) => api<{ type: string }>(`${KEY}/${id}/complete`, { method: 'POST' }),
    {
      invalidate: [KEY],
      success: (r) =>
        r.type === 'EXPORT'
          ? 'Export prepared. The student has been emailed a download link.'
          : 'Account deleted. The student has been told by email.',
    },
  );

  return (
    <>
      <PageTitle eyebrow="Students" title="Data requests">
        Requests under the Digital Personal Data Protection Act. Aim to complete each within 7
        working days. Exports are prepared from everything we hold about the student and stay
        downloadable for 7 days. Deleting an account erases personal data; invoices are kept for GST
        and certificates stay verifiable.
      </PageTitle>

      <div className="mb-6 w-56">
        <Field label="Show">
          <Select
            value={status}
            onValueChange={setStatus}
            options={[
              {
                value: 'open',
                label: `Open (${(data?.counts.PENDING ?? 0) + (data?.counts.IN_PROGRESS ?? 0)})`,
              },
              { value: 'COMPLETED', label: 'Completed' },
              { value: 'REJECTED', label: 'Rejected or cancelled' },
              { value: 'all', label: 'All' },
            ]}
          />
        </Field>
      </div>

      {isLoading ? (
        <Loading />
      ) : error || !data ? (
        <LoadError error={error} />
      ) : !data.requests.length ? (
        <EmptyState
          title="Nothing here"
          description="Requests appear when a student asks from their Your data page."
        />
      ) : (
        <Table label="Data requests" density="compact">
          <TableHeader>
            <TableRow>
              <TableHead>Request</TableHead>
              <TableHead>Student</TableHead>
              <TableHead>Asked</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.requests.map((r) => {
              const isOpen = r.status === 'PENDING' || r.status === 'IN_PROGRESS';
              return (
                <TableRow key={r.id}>
                  <TableCell className="text-sm font-medium">{TYPE[r.type]}</TableCell>
                  <TableCell className="text-sm">
                    {r.user.status === 'DELETED' ? (
                      <span className="text-ink-subtle">Deleted student</span>
                    ) : (
                      <Link
                        href={`/students/${r.user.id}`}
                        className="text-primary hover:underline"
                      >
                        {r.user.fullName}
                      </Link>
                    )}
                    <span className="block text-xs text-ink-subtle">{r.user.email}</span>
                  </TableCell>
                  <TableCell className="text-sm whitespace-nowrap">
                    {fmtDate(r.requestedAt)}
                  </TableCell>
                  <TableCell className="text-sm">
                    <StatusBadge status={r.status} />
                    {r.resolvedAt ? (
                      <span className="mt-1 block text-xs text-ink-subtle">
                        {fmtDate(r.resolvedAt)}
                        {r.resolvedBy ? ` by ${r.resolvedBy.fullName}` : ''}
                      </span>
                    ) : null}
                    {r.notes ? (
                      <span className="mt-1 block max-w-64 text-xs text-ink-subtle">{r.notes}</span>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    {canWrite && isOpen ? (
                      <span className="flex flex-wrap justify-end gap-2">
                        {r.type === 'EXPORT' ? (
                          <ConfirmButton
                            label="Prepare export"
                            variant="secondary"
                            confirmVariant="primary"
                            title={`Prepare ${r.user.fullName}'s data?`}
                            description="A file with everything we hold about the student is created and they are emailed a link to download it from their account (for 7 days)."
                            confirmLabel="Prepare and email"
                            onConfirm={() => complete.mutateAsync(r.id)}
                          />
                        ) : (
                          <ConfirmButton
                            label="Delete account"
                            variant="danger"
                            title={`Delete ${r.user.fullName}'s account?`}
                            description={
                              <>
                                <p>
                                  This cannot be undone. The student is signed out everywhere and
                                  their profile, progress, test answers, sign-in history and
                                  live-class records are erased. Remaining access ends without a
                                  refund.
                                </p>
                                <p className="mt-2">
                                  Kept: invoices and payments (GST law) and certificates, which stay
                                  verifiable.
                                </p>
                              </>
                            }
                            confirmLabel="Delete account"
                            onConfirm={() => complete.mutateAsync(r.id)}
                          />
                        )}
                        <RejectDialog request={r} />
                      </span>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </>
  );
}

function RejectDialog({ request }: { request: DataRequest }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<{
    message: string;
    fields: Record<string, string>;
  } | null>(null);
  const reject = useAction(() => api(`${KEY}/${request.id}/reject`, { body: { reason } }), {
    invalidate: [KEY],
    success: 'Request closed. The student has been told why.',
    silentError: true,
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        setFailure(null);
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost">
          Reject
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Reject this request?"
        description="Only where the law allows it, for example when you cannot confirm who is asking. The student receives your reason by email."
        size="sm"
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            reject.mutate(undefined, {
              onSuccess: () => setOpen(false),
              onError: (err) => setFailure(serverFieldErrors(err)),
            });
          }}
        >
          <FormError message={failure?.message ?? null} />
          <Field label="Reason (sent to the student)" error={failure?.fields.reason}>
            <Textarea rows={4} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost">Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="danger" loading={reject.isPending}>
              Reject request
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

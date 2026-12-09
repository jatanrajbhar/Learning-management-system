'use client';

import {
  Badge,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTrigger,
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
  Textarea,
  toast,
} from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import { useSearchParams } from 'next/navigation';
import { useRef, useState } from 'react';
import { PageTitle } from '@/components/admin-shell';
import { useCan } from '@/components/admin-context';
import { FormError, LoadError, Loading, serverFieldErrors } from '@/components/common';
import { fmtDay } from '@/lib/can';
import { upload, useAction, useApi } from '@/lib/query';

const KEY = '/admin/certificates';
const IMAGE_MAX_BYTES = 1024 * 1024;

interface Certificate {
  id: string;
  certificateNumber: string;
  nameOnCertificate: string;
  completedAt: string;
  issuedAt: string;
  revokedAt: string | null;
  revokedReason: string | null;
  replacesId: string | null;
  user: { id: string; email: string; fullName: string };
  course: { title: string };
  revokedBy: { fullName: string } | null;
}
interface ListResponse {
  certificates: Certificate[];
  total: number;
  pageSize: number;
  branding: { signature: boolean; seal: boolean };
}

const STATUS_OPTIONS = [
  { value: 'any', label: 'Any status' },
  { value: 'valid', label: 'Valid' },
  { value: 'revoked', label: 'Revoked' },
];

/** Certificates (SPEC §2.10, §3): list, revoke, reissue with a corrected name, branding. */
export default function CertificatesPage() {
  // Opened from a student's profile with ?q=<email>.
  const initial = useSearchParams().get('q')?.slice(0, 120) ?? '';
  const [q, setQ] = useState(initial);
  const [search, setSearch] = useState(initial);
  const [status, setStatus] = useState('any');
  const [page, setPage] = useState(1);
  const canWrite = useCan('students.write');
  const canBrand = useCan('settings.write');

  const params = new URLSearchParams({
    ...(search ? { q: search } : {}),
    ...(status !== 'any' ? { status } : {}),
    page: String(page),
  });
  const { data, error, isLoading } = useApi<ListResponse>(`${KEY}?${params.toString()}`);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <PageTitle
        eyebrow="Students"
        title="Certificates"
        actions={
          <Button asChild variant="secondary">
            <a href={`/api${KEY}/export?${params.toString()}`}>Export CSV</a>
          </Button>
        }
      >
        Issued automatically when a student completes every required sub-chapter and has confirmed
        their name. A revoked certificate shows as revoked on the public verification page.
      </PageTitle>

      {canBrand && data ? <Branding branding={data.branding} /> : null}

      <form
        className="mb-6 grid gap-3 sm:grid-cols-[1fr_12rem]"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(q.trim());
          setPage(1);
        }}
      >
        <Field label="Search" hint="Certificate number, name on the certificate or email.">
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onBlur={() => setSearch(q.trim())}
          />
        </Field>
        <Field label="Status">
          <Select
            value={status}
            onValueChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
            options={STATUS_OPTIONS}
          />
        </Field>
        <button type="submit" className="sr-only">
          Search
        </button>
      </form>

      {isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : !data?.certificates.length ? (
        <EmptyState
          title="No certificates match"
          description="Certificates appear here once students complete a course."
        />
      ) : (
        <>
          <Table label="Certificates" density="compact">
            <TableHeader>
              <TableRow>
                <TableHead>Number</TableHead>
                <TableHead>Name on certificate</TableHead>
                <TableHead>Course</TableHead>
                <TableHead>Issued</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.certificates.map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="figures whitespace-nowrap">
                    {c.certificateNumber}
                    {c.replacesId ? (
                      <span className="block text-xs text-ink-subtle">Reissue</span>
                    ) : null}
                  </TableCell>
                  <TableCell className="text-sm">
                    {c.nameOnCertificate}
                    <span className="block text-xs text-ink-subtle">{c.user.email}</span>
                  </TableCell>
                  <TableCell className="max-w-56 text-sm">{c.course.title}</TableCell>
                  <TableCell className="text-sm whitespace-nowrap">{fmtDay(c.issuedAt)}</TableCell>
                  <TableCell className="text-sm">
                    {c.revokedAt ? (
                      <>
                        <Badge tone="error">Revoked</Badge>
                        <span className="mt-1 block max-w-48 text-xs text-ink-subtle">
                          {fmtDay(c.revokedAt)}
                          {c.revokedBy ? ` by ${c.revokedBy.fullName}` : ''}: {c.revokedReason}
                        </span>
                      </>
                    ) : (
                      <Badge tone="success">Valid</Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <span className="flex flex-wrap justify-end gap-2">
                      <Button asChild size="sm" variant="ghost">
                        <a href={`/api${KEY}/${c.id}/pdf`} target="_blank" rel="noopener">
                          PDF
                        </a>
                      </Button>
                      {canWrite && !c.revokedAt ? (
                        <>
                          <RevokeDialog certificate={c} />
                          <ReissueDialog certificate={c} />
                        </>
                      ) : null}
                    </span>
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

function Branding({ branding }: { branding: ListResponse['branding'] }) {
  return (
    <section
      aria-label="Certificate signature and seal"
      className="mb-8 flex flex-col gap-4 border-b border-rule pb-6 md:flex-row md:items-end md:justify-between"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:gap-8">
        <BrandingImage kind="signature" label="Signature" present={branding.signature} />
        <BrandingImage kind="seal" label="Seal" present={branding.seal} />
      </div>
      <div className="flex flex-col gap-1 md:items-end">
        <Button asChild size="sm" variant="secondary">
          <a href={`/api${KEY}/preview.pdf`} target="_blank" rel="noopener">
            Preview a specimen
          </a>
        </Button>
        <p className="text-xs text-ink-subtle">
          The signatory&apos;s name and title are set under Settings.
        </p>
      </div>
    </section>
  );
}

function BrandingImage({
  kind,
  label,
  present,
}: {
  kind: 'signature' | 'seal';
  label: string;
  present: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const send = useAction((form: FormData) => upload(`${KEY}/branding/${kind}`, form), {
    invalidate: [KEY],
    success: `${label} uploaded. New certificates use it; issued PDFs are not changed.`,
  });
  return (
    <div className="flex items-center gap-3">
      <div className="flex flex-col">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs text-ink-subtle">
          {present ? 'Uploaded' : 'Not uploaded — a blank line is printed'}
        </span>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg"
        className="sr-only"
        aria-label={`${label} image`}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          if (file.size > IMAGE_MAX_BYTES)
            return void toast({ title: 'Images can be up to 1 MB.', tone: 'error' });
          const form = new FormData();
          form.set('file', file);
          send.mutate(form);
          e.target.value = '';
        }}
      />
      <Button
        size="sm"
        variant="secondary"
        loading={send.isPending}
        onClick={() => fileRef.current?.click()}
      >
        {present ? 'Replace' : 'Upload'}
      </Button>
    </div>
  );
}

function RevokeDialog({ certificate }: { certificate: Certificate }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<{
    message: string;
    fields: Record<string, string>;
  } | null>(null);
  const revoke = useAction(() => api(`${KEY}/${certificate.id}/revoke`, { body: { reason } }), {
    invalidate: [KEY],
    success: 'Certificate revoked.',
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
          Revoke
        </Button>
      </DialogTrigger>
      <DialogContent
        title={`Revoke ${certificate.certificateNumber}?`}
        description="The verification page will show it as revoked from now on. This cannot be undone; issue a replacement if needed."
        size="sm"
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            revoke.mutate(undefined, {
              onSuccess: () => setOpen(false),
              onError: (err) => setFailure(serverFieldErrors(err)),
            });
          }}
        >
          <FormError message={failure?.message ?? null} />
          <Field label="Reason" hint="Recorded in the audit log." error={failure?.fields.reason}>
            <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost">Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="danger" loading={revoke.isPending}>
              Revoke certificate
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ReissueDialog({ certificate }: { certificate: Certificate }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(certificate.nameOnCertificate);
  const [failure, setFailure] = useState<{
    message: string;
    fields: Record<string, string>;
  } | null>(null);
  const reissue = useAction(
    () =>
      api<{ number: string }>(`${KEY}/${certificate.id}/reissue`, {
        body: name.trim() === certificate.nameOnCertificate ? {} : { fullName: name },
      }),
    {
      invalidate: [KEY],
      success: (out) => `Reissued as ${out.number}. The student has been emailed.`,
      silentError: true,
    },
  );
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
          Reissue
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Reissue with a corrected name"
        description={`${certificate.certificateNumber} is revoked and a new certificate with a new number replaces it.`}
        size="sm"
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            reissue.mutate(undefined, {
              onSuccess: () => setOpen(false),
              onError: (err) => setFailure(serverFieldErrors(err)),
            });
          }}
        >
          <FormError message={failure?.message ?? null} />
          <Field
            label="Name on the new certificate"
            hint="Also updates the student's name on their account."
            error={failure?.fields.fullName}
          >
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost">Cancel</Button>
            </DialogClose>
            <Button type="submit" loading={reissue.isPending}>
              Revoke and reissue
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

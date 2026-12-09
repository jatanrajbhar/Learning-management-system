'use client';

import {
  Alert,
  Button,
  Checkbox,
  Field,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Textarea,
} from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import { PROFESSION_LABELS } from '@codeforge/validation';
import Link from 'next/link';
import { use, useState } from 'react';
import { useCan } from '@/components/admin-context';
import { PageTitle, Panel } from '@/components/admin-shell';
import { FormError, LoadError, Loading, serverFieldErrors, StatusBadge } from '@/components/common';
import { fmtDate } from '@/lib/can';
import { useAction, useApi } from '@/lib/query';

interface Enquiry {
  id: string;
  reference: string;
  name: string;
  email: string;
  phone: string | null;
  profession: keyof typeof PROFESSION_LABELS | null;
  subject: string;
  message: string;
  status: 'NEW' | 'REPLIED' | 'CLOSED';
  consentGiven: boolean;
  sourcePage: string | null;
  createdAt: string;
  acknowledgedAt: string | null;
  assignedTo: { id: string; fullName: string } | null;
  notes: { id: string; body: string; createdAt: string; adminUser: { fullName: string } }[];
  replies: {
    id: string;
    subject: string;
    body: string;
    createdAt: string;
    adminUser: { fullName: string };
    emailLog: { status: string; error: string | null } | null;
  }[];
}

export default function EnquiryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const path = `/admin/enquiries/${id}`;
  const canWrite = useCan('enquiries.write');
  const { data: e, error, isLoading } = useApi<Enquiry>(path);
  const staff = useApi<{ staff: { id: string; fullName: string }[] }>('/admin/staff-directory');

  const update = useAction(
    (body: { status?: string; assignedToAdminId?: string | null }) =>
      api(path, { method: 'PATCH', body }),
    {
      invalidate: ['/admin/enquiries'],
      success: 'Updated.',
    },
  );

  if (isLoading) return <Loading />;
  if (error || !e) return <LoadError error={error} />;

  const thread = [
    ...e.replies.map((r) => ({ kind: 'reply' as const, at: r.createdAt, item: r })),
    ...e.notes.map((n) => ({ kind: 'note' as const, at: n.createdAt, item: n })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return (
    <>
      <PageTitle
        eyebrow={
          <Link href="/enquiries" className="hover:text-ink">
            Enquiries
          </Link>
        }
        title={e.subject}
        actions={
          canWrite ? (
            e.status === 'CLOSED' ? (
              <Button
                variant="secondary"
                onClick={() => update.mutate({ status: e.replies.length ? 'REPLIED' : 'NEW' })}
              >
                Reopen
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => update.mutate({ status: 'CLOSED' })}>
                Close
              </Button>
            )
          ) : null
        }
      >
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <StatusBadge status={e.status} />
          <span className="figures">{e.reference}</span> · received {fmtDate(e.createdAt)}
        </span>
      </PageTitle>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="flex min-w-0 flex-col gap-8">
          <Panel title="Message">
            <p className="max-w-reading whitespace-pre-wrap">{e.message}</p>
          </Panel>

          {thread.length ? (
            <Panel title="Replies and notes">
              <ol className="flex flex-col gap-4">
                {thread.map((t) =>
                  t.kind === 'reply' ? (
                    <li key={t.item.id} className="border-l-2 border-primary pl-4">
                      <p className="text-xs text-ink-subtle">
                        Reply by {t.item.adminUser.fullName} · {fmtDate(t.at)} ·{' '}
                        {t.item.emailLog?.status === 'SENT'
                          ? 'Email sent'
                          : t.item.emailLog?.status === 'FAILED'
                            ? `Email failed: ${t.item.emailLog.error}`
                            : 'Email queued'}
                      </p>
                      <p className="font-medium">{t.item.subject}</p>
                      <p className="whitespace-pre-wrap text-sm">{t.item.body}</p>
                    </li>
                  ) : (
                    <li
                      key={t.item.id}
                      className="border-l-2 border-accent bg-accent-tint px-4 py-2"
                    >
                      <p className="text-xs text-ink-subtle">
                        Internal note by {t.item.adminUser.fullName} · {fmtDate(t.at)}
                      </p>
                      <p className="whitespace-pre-wrap text-sm">{t.item.body}</p>
                    </li>
                  ),
                )}
              </ol>
            </Panel>
          ) : null}

          {canWrite ? <ReplyForm enquiry={e} path={path} /> : null}
          {canWrite ? <NoteForm path={path} /> : null}
        </div>

        <aside className="flex flex-col gap-6">
          <Panel title="Sender">
            <Table label="Sender" density="compact">
              <TableBody>
                {[
                  ['Name', e.name],
                  [
                    'Email',
                    <a
                      key="e"
                      href={`mailto:${e.email}`}
                      className="break-all text-primary underline"
                    >
                      {e.email}
                    </a>,
                  ],
                  ['Mobile', e.phone ?? '—'],
                  ['Profession', e.profession ? PROFESSION_LABELS[e.profession] : '—'],
                  ['Sent from', e.sourcePage ?? '—'],
                  ['Consent', e.consentGiven ? 'Given' : 'No'],
                  ['Acknowledged', e.acknowledgedAt ? fmtDate(e.acknowledgedAt) : 'Not yet'],
                ].map(([k, v]) => (
                  <TableRow key={String(k)}>
                    <TableHead scope="row" className="w-28">
                      {k}
                    </TableHead>
                    <TableCell className="text-sm">{v}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Panel>
          <Panel title="Assigned to">
            <Select
              aria-label="Assigned to"
              disabled={!canWrite}
              value={e.assignedTo?.id ?? 'none'}
              onValueChange={(v) => update.mutate({ assignedToAdminId: v === 'none' ? null : v })}
              options={[
                { value: 'none', label: 'Nobody' },
                ...(staff.data?.staff ?? []).map((s) => ({ value: s.id, label: s.fullName })),
              ]}
            />
          </Panel>
        </aside>
      </div>
    </>
  );
}

function ReplyForm({ enquiry, path }: { enquiry: Enquiry; path: string }) {
  const [subject, setSubject] = useState(
    enquiry.subject.startsWith('Re:') ? enquiry.subject : `Re: ${enquiry.subject}`,
  );
  const [body, setBody] = useState('');
  const [close, setClose] = useState(false);
  const [errors, setErrors] = useState<{ message: string | null; fields: Record<string, string> }>({
    message: null,
    fields: {},
  });
  const send = useAction(
    (payload: { subject: string; body: string; close: boolean }) =>
      api(`${path}/replies`, { body: payload }),
    {
      invalidate: ['/admin/enquiries'],
      success: `Reply sent to ${enquiry.email}.`,
      silentError: true,
    },
  );

  return (
    <Panel
      title="Reply by email"
      description={`Sent to ${enquiry.email} from the academy's address, signed with your name.`}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={async (ev) => {
          ev.preventDefault();
          setErrors({ message: null, fields: {} });
          try {
            await send.mutateAsync({ subject, body, close });
            setBody('');
          } catch (error) {
            setErrors(serverFieldErrors(error));
          }
        }}
      >
        <FormError message={errors.message} />
        <Field label="Subject" error={errors.fields.subject}>
          <Input value={subject} onChange={(ev) => setSubject(ev.target.value)} />
        </Field>
        <Field
          label="Reply"
          hint="Plain text. Leave a blank line between paragraphs."
          error={errors.fields.body}
        >
          <Textarea rows={8} value={body} onChange={(ev) => setBody(ev.target.value)} />
        </Field>
        <Alert tone="info">
          Explain what the course covers. Do not give advice on the sender&rsquo;s particular case.
        </Alert>
        <Checkbox
          label="Close the enquiry after sending"
          checked={close}
          onCheckedChange={(v) => setClose(v === true)}
        />
        <Button
          type="submit"
          loading={send.isPending}
          disabled={body.trim().length < 10}
          className="self-start"
        >
          Send reply
        </Button>
      </form>
    </Panel>
  );
}

function NoteForm({ path }: { path: string }) {
  const [body, setBody] = useState('');
  const add = useAction((text: string) => api(`${path}/notes`, { body: { body: text } }), {
    invalidate: [path],
    success: 'Note added.',
  });
  return (
    <Panel title="Internal note" description="Visible to staff only.">
      <form
        className="flex flex-col gap-3"
        onSubmit={async (ev) => {
          ev.preventDefault();
          await add.mutateAsync(body);
          setBody('');
        }}
      >
        <Textarea
          aria-label="Internal note"
          rows={3}
          value={body}
          onChange={(ev) => setBody(ev.target.value)}
        />
        <Button
          type="submit"
          variant="secondary"
          loading={add.isPending}
          disabled={!body.trim()}
          className="self-start"
        >
          Add note
        </Button>
      </form>
    </Panel>
  );
}

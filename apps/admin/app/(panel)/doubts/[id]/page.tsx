'use client';

import { Alert, Button, Field, Textarea } from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import Link from 'next/link';
import { use, useState } from 'react';
import { useCan } from '@/components/admin-context';
import { PageTitle, Panel } from '@/components/admin-shell';
import { FormError, LoadError, Loading, serverFieldErrors, StatusBadge } from '@/components/common';
import { fmtDate } from '@/lib/can';
import { useAction, useApi } from '@/lib/query';

interface Doubt {
  id: string;
  subject: string;
  body: string;
  status: 'OPEN' | 'ANSWERED' | 'RESOLVED';
  student: { id: string; fullName: string; email: string };
  course: string | null;
  lecture: string | null;
  createdAt: string;
  replies: { id: string; body: string; createdAt: string; from: 'staff' | 'student'; staffName: string | null }[];
}

export default function StudentQuestionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const path = `/admin/doubts/${id}`;
  const canWrite = useCan('doubts.write');
  const { data: d, error, isLoading } = useApi<Doubt>(path);
  const [body, setBody] = useState('');
  const [errors, setErrors] = useState<{ message: string | null; fields: Record<string, string> }>({
    message: null,
    fields: {},
  });

  const reply = useAction((payload: { body: string }) => api(`${path}/replies`, { body: payload }), {
    invalidate: ['/admin/doubts'],
    success: 'Reply sent. The student can see it now.',
    silentError: true,
  });
  const setStatus = useAction((status: 'OPEN' | 'RESOLVED') => api(path, { method: 'PATCH', body: { status } }), {
    invalidate: ['/admin/doubts'],
    success: 'Updated.',
  });

  if (isLoading) return <Loading />;
  if (error || !d) return <LoadError error={error} />;

  return (
    <>
      <PageTitle
        eyebrow={
          <Link href="/doubts" className="hover:text-ink">
            Student questions
          </Link>
        }
        title={d.subject}
        actions={
          canWrite ? (
            d.status === 'RESOLVED' ? (
              <Button variant="secondary" onClick={() => setStatus.mutate('OPEN')}>
                Reopen
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => setStatus.mutate('RESOLVED')}>
                Close without replying
              </Button>
            )
          ) : null
        }
      >
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <StatusBadge status={d.status} />
          {d.student.fullName} · {d.student.email} · asked {fmtDate(d.createdAt)}
          {d.lecture ? <> · Lecture {d.lecture}</> : d.course ? <> · {d.course}</> : null}
        </span>
      </PageTitle>

      <div className="flex max-w-3xl flex-col gap-6">
        <Panel title="Conversation">
          <ol className="flex flex-col gap-4">
            <li className="border-l-2 border-rule-strong pl-4">
              <p className="text-xs text-ink-subtle">
                {d.student.fullName} · {fmtDate(d.createdAt)}
              </p>
              <p className="whitespace-pre-wrap text-sm">{d.body}</p>
            </li>
            {d.replies.map((r) => (
              <li
                key={r.id}
                className={r.from === 'staff' ? 'border-l-2 border-primary pl-4' : 'border-l-2 border-rule-strong pl-4'}
              >
                <p className="text-xs text-ink-subtle">
                  {r.from === 'staff' ? `${r.staffName ?? 'Staff'} (academy)` : d.student.fullName} ·{' '}
                  {fmtDate(r.createdAt)}
                </p>
                <p className="whitespace-pre-wrap text-sm">{r.body}</p>
              </li>
            ))}
          </ol>
        </Panel>

        {canWrite ? (
          <Panel title="Reply" description="Shown to the student on their Ask faculty page, under your name.">
            <form
              className="flex flex-col gap-4"
              onSubmit={async (ev) => {
                ev.preventDefault();
                setErrors({ message: null, fields: {} });
                try {
                  await reply.mutateAsync({ body });
                  setBody('');
                } catch (e) {
                  setErrors(serverFieldErrors(e));
                }
              }}
            >
              <FormError message={errors.message} />
              <Field label="Your reply" error={errors.fields.body}>
                <Textarea rows={7} value={body} onChange={(ev) => setBody(ev.target.value)} />
              </Field>
              <Alert tone="info">
                The student is not emailed. They see the reply the next time they open their portal.
              </Alert>
              <Button type="submit" loading={reply.isPending} disabled={!body.trim()} className="self-start">
                Send reply
              </Button>
            </form>
          </Panel>
        ) : null}
      </div>
    </>
  );
}

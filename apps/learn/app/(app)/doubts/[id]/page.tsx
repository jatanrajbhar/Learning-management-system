import { Badge, PageHeader, Panel } from '@codeforge/ui';
import { DOUBT_STATUS_LABELS, type DoubtStatus } from '@codeforge/validation';
import { ArrowLeft } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { shortDate } from '@/lib/billing';
import { serverJson } from '@/lib/server-api';
import { ReplyForm, ResolveButton } from './thread-actions';

export const metadata: Metadata = { title: 'Question' };

type Params = Promise<{ id: string }>;

interface Thread {
  id: string;
  subject: string;
  body: string;
  status: DoubtStatus;
  createdAt: string;
  course: { title: string } | null;
  lecture: { id: string; label: string; title: string; courseSlug: string } | null;
  replies: {
    id: string;
    body: string;
    createdAt: string;
    from: 'staff' | 'student';
    staffName: string | null;
  }[];
}

const TONE = { OPEN: 'neutral', ANSWERED: 'success', RESOLVED: 'primary' } as const;

function Message({
  who,
  when,
  body,
  staff,
}: {
  who: string;
  when: string;
  body: string;
  staff?: boolean;
}) {
  return (
    <li
      className={`flex flex-col gap-2 rounded-md border px-4 py-4 ${staff ? 'border-primary/30 bg-primary-tint' : 'border-rule bg-surface'}`}
    >
      <p className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">{who}</span>
        <span className="text-xs text-ink-subtle">{when}</span>
      </p>
      <p className="whitespace-pre-line text-[0.95rem] text-ink">{body}</p>
    </li>
  );
}

export default async function DoubtPage({ params }: { params: Params }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const doubt = await serverJson<Thread>(`/learn/doubts/${id}`);
  if (!doubt) notFound();

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Link href="/doubts" className="inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink">
        <ArrowLeft size={15} strokeWidth={1.5} aria-hidden /> All questions
      </Link>
      <PageHeader
        eyebrow={
          doubt.lecture ? (
            <Link href={`/courses/${doubt.lecture.courseSlug}/${doubt.lecture.id}`} className="hover:text-ink">
              Lecture {doubt.lecture.label} · {doubt.lecture.title}
            </Link>
          ) : (
            (doubt.course?.title ?? 'General question')
          )
        }
        title={doubt.subject}
      >
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone={TONE[doubt.status]}>{DOUBT_STATUS_LABELS[doubt.status]}</Badge>
          <span className="text-xs text-ink-subtle">Asked {shortDate(doubt.createdAt)}</span>
        </div>
      </PageHeader>

      <ol className="flex flex-col gap-3" aria-label="Conversation">
        <Message who="You" when={shortDate(doubt.createdAt)} body={doubt.body} />
        {doubt.replies.map((r) => (
          <Message
            key={r.id}
            staff={r.from === 'staff'}
            who={r.from === 'staff' ? `${r.staffName ?? 'Faculty'} · Webwright Academy` : 'You'}
            when={shortDate(r.createdAt)}
            body={r.body}
          />
        ))}
      </ol>

      {doubt.status === 'RESOLVED' ? (
        <Panel tone="sunken">
          <p className="text-sm text-ink-muted">
            This question is marked resolved. Reply below if you need more help and it will be
            reopened.
          </p>
        </Panel>
      ) : null}

      <Panel title={doubt.replies.length ? 'Reply' : 'Add to your question'}>
        <ReplyForm doubtId={doubt.id} />
      </Panel>
      {doubt.status !== 'RESOLVED' ? (
        <div className="flex flex-wrap items-center gap-3 text-sm text-ink-muted">
          Got your answer? <ResolveButton doubtId={doubt.id} />
        </div>
      ) : null}
    </div>
  );
}

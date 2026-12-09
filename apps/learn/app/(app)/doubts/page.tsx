import { Alert, Badge, EmptyState, PageHeader, Panel, PanelList } from '@codeforge/ui';
import { DOUBT_STATUS_LABELS, type DoubtStatus } from '@codeforge/validation';
import type { Metadata } from 'next';
import Link from 'next/link';
import { shortDate } from '@/lib/billing';
import { serverJson } from '@/lib/server-api';
import { AskForm } from './ask-form';

export const metadata: Metadata = { title: 'Ask faculty' };

type Search = Promise<Record<string, string | string[] | undefined>>;

interface DoubtRow {
  id: string;
  subject: string;
  preview: string;
  status: DoubtStatus;
  updatedAt: string;
  course: { title: string } | null;
  lecture: { label: string; title: string } | null;
  lastReplyFrom: 'staff' | 'student' | null;
}

const TONE = { OPEN: 'neutral', ANSWERED: 'success', RESOLVED: 'primary' } as const;

/** LEARN "Ask faculty": questions about a lecture or a test go to the faculty, who reply here. */
export default async function DoubtsPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const lectureParam = Array.isArray(params.lecture) ? params.lecture[0] : params.lecture;
  const lectureId = lectureParam && /^[0-9a-f-]{36}$/i.test(lectureParam) ? lectureParam : null;

  const [list, lecture] = await Promise.all([
    serverJson<{ doubts: DoubtRow[]; counts: Record<string, number> }>('/learn/doubts'),
    lectureId
      ? // A locked or unknown lecture just means the form is not pre-filled.
        serverJson<{ id: string; label: string; title: string }>(`/learn/sub-chapters/${lectureId}`).catch(() => null)
      : Promise.resolve(null),
  ]);
  const doubts = list?.doubts ?? [];
  const waitingOnYou = doubts.filter((d) => d.status === 'ANSWERED').length;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Study tools"
        title="Ask faculty"
        description="Stuck on a lecture, an exercise or a test question? Ask here and the faculty will reply on this page."
      />

      {waitingOnYou > 0 ? (
        <Alert tone="success">
          {waitingOnYou === 1
            ? 'The faculty have replied to one of your questions.'
            : `The faculty have replied to ${waitingOnYou} of your questions.`}
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)] lg:items-start">
        <Panel title="Ask a new question">
          <AskForm lecture={lecture ? { id: lecture.id, label: lecture.label, title: lecture.title } : null} />
        </Panel>

        <Panel title="Your questions" flush>
          {doubts.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title="No questions yet"
                description="Questions you ask, and the faculty's replies, will be listed here."
              />
            </div>
          ) : (
            <PanelList>
              {doubts.map((d) => (
                <li key={d.id}>
                  <Link
                    href={`/doubts/${d.id}`}
                    className="flex flex-col gap-1.5 px-5 py-4 hover:bg-sunken"
                  >
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{d.subject}</span>
                      <Badge tone={TONE[d.status]}>{DOUBT_STATUS_LABELS[d.status]}</Badge>
                    </span>
                    <span className="line-clamp-2 text-sm text-ink-muted">{d.preview}</span>
                    <span className="flex flex-wrap gap-x-3 text-xs text-ink-subtle">
                      {d.lecture ? (
                        <span>
                          Lecture {d.lecture.label} · {d.lecture.title}
                        </span>
                      ) : d.course ? (
                        <span>{d.course.title}</span>
                      ) : null}
                      <span>Updated {shortDate(d.updatedAt)}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </PanelList>
          )}
        </Panel>
      </div>
    </div>
  );
}

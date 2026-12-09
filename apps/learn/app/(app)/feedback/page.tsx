import { Badge, PageHeader, Panel } from '@codeforge/ui';
import { FEEDBACK_CATEGORY_LABELS } from '@codeforge/validation';
import type { Metadata } from 'next';
import { serverJson } from '@/lib/server-api';
import { FeedbackForm } from './feedback-form';

export const metadata: Metadata = { title: 'Give feedback' };

interface CourseRow {
  slug: string;
  title: string;
  access: { active: boolean };
}

interface FeedbackRow {
  id: string;
  category: keyof typeof FEEDBACK_CATEGORY_LABELS;
  rating: number;
  message: string;
  status: 'NEW' | 'REVIEWED';
  adminNote: string | null;
  course: { title: string } | null;
  createdAt: string;
}

const dateFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

/** LEARN "Give feedback" (student-requested): a short form, plus the student's own history. */
export default async function FeedbackPage() {
  const [courses, mine] = await Promise.all([
    serverJson<{ courses: CourseRow[] }>('/learn/courses'),
    serverJson<{ feedback: FeedbackRow[] }>('/learn/feedback'),
  ]);
  const enrolled = (courses?.courses ?? [])
    .filter((c) => c.access.active)
    .map((c) => ({ id: c.slug, title: c.title }));

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Feedback"
        title="Tell us what you think"
        description="About a course, the teaching, live classes, or the platform itself. We read every message, and it helps us improve the academy for everyone."
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,28rem)_minmax(0,1fr)] lg:items-start">
        <Panel title="Share your feedback">
          <FeedbackForm courses={enrolled} />
        </Panel>
        <Panel title="Your feedback">
          <p className="mb-4 text-sm text-ink-muted">
            What you have sent us, and whether we have read it.
          </p>
          {!mine?.feedback.length ? (
            <p className="text-sm text-ink-muted">You have not sent any feedback yet.</p>
          ) : (
            <ul className="flex flex-col divide-y divide-rule">
              {mine.feedback.map((f) => (
                <li key={f.id} className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-medium">{FEEDBACK_CATEGORY_LABELS[f.category]}</span>
                      {f.course ? (
                        <span className="text-ink-subtle">· {f.course.title}</span>
                      ) : null}
                    </span>
                    <Badge tone={f.status === 'REVIEWED' ? 'success' : 'neutral'}>
                      {f.status === 'REVIEWED' ? 'Read by the academy' : 'Awaiting review'}
                    </Badge>
                  </div>
                  <p className="text-accent">
                    <span aria-hidden>
                      {'★'.repeat(f.rating)}
                      <span className="text-rule-strong">{'★'.repeat(5 - f.rating)}</span>
                    </span>
                    <span className="sr-only">Rated {f.rating} out of 5</span>
                  </p>
                  <p className="text-sm text-ink-muted">{f.message}</p>
                  {f.adminNote ? (
                    <p className="rounded-sm bg-sunken px-3 py-2 text-sm text-ink">
                      <span className="font-medium">Our reply: </span>
                      {f.adminNote}
                    </p>
                  ) : null}
                  <p className="text-xs text-ink-subtle">
                    Sent {dateFmt.format(new Date(f.createdAt))}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

import { Badge, EmptyState, PageHeader, Panel, ProgressBar, Stat } from '@codeforge/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { shortDate } from '@/lib/billing';
import { serverJson } from '@/lib/server-api';

export const metadata: Metadata = { title: 'My progress' };

interface Overview {
  courses: {
    slug: string;
    title: string;
    active: boolean;
    percent: number;
    completed: number;
    total: number;
    watchedSeconds: number;
    chapters: { position: number; title: string; total: number; completed: number }[];
  }[];
  stats: {
    hoursWatched: number;
    lecturesCompleted: number;
    testsTaken: number;
    testsPassed: number;
    averagePercent: number | null;
    streak: { current: number; best: number };
    daysActive: number;
  };
  attempts: {
    id: string;
    subChapterId: string;
    courseSlug: string;
    courseTitle: string;
    label: string;
    title: string;
    attemptNumber: number;
    correctCount: number;
    total: number;
    passed: boolean;
    completedAt: string;
  }[];
}

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** LEARN "My progress": how far along the student is, how they are doing in tests, and their streak. */
export default async function ProgressPage() {
  const data = await serverJson<Overview>('/learn/progress');
  if (!data || (data.courses.length === 0 && data.attempts.length === 0)) {
    return (
      <div className="flex flex-col gap-8">
        <PageHeader eyebrow="Learn" title="My progress" />
        <EmptyState
          eyebrow="Progress"
          title="Nothing to show yet"
          description="Once you subscribe to a course and start watching, your progress and test results appear here."
          action={
            <Link href="/courses" className="text-primary underline underline-offset-4">
              Browse courses
            </Link>
          }
        />
      </div>
    );
  }
  const { stats } = data;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Learn"
        title="My progress"
        description="Where you are in each course, every test you have taken, and how steadily you have been studying."
      />

      <dl className="grid grid-cols-2 gap-x-6 gap-y-6 border-y border-rule py-6 lg:grid-cols-4">
        <Stat label="Study streak" value={days(stats.streak.current)} note={`Best: ${days(stats.streak.best)}`} />
        <Stat label="Hours watched" value={stats.hoursWatched.toFixed(1)} note={`${stats.lecturesCompleted} lectures completed`} />
        <Stat
          label="Tests passed"
          value={`${stats.testsPassed}/${stats.testsTaken}`}
          note={stats.testsTaken ? 'Including retakes' : 'None taken yet'}
        />
        <Stat
          label="Average score"
          value={stats.averagePercent === null ? '—' : `${stats.averagePercent}%`}
          note={`${days(stats.daysActive)} studied in all`}
        />
      </dl>

      {data.courses.map((c) => (
        <Panel
          key={c.slug}
          title={c.title}
          action={
            <Link href={`/courses/${c.slug}`} className="text-sm text-primary underline underline-offset-4">
              Open course
            </Link>
          }
        >
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <ProgressBar value={c.percent} label={`${c.title} progress`} tone={c.percent === 100 ? 'success' : 'primary'} />
              <p className="figures text-sm text-ink-muted">
                {c.completed} of {c.total} required lectures done · {c.percent}%
                {!c.active ? ' · access ended' : ''}
              </p>
            </div>
            <ul className="grid gap-x-8 gap-y-3 md:grid-cols-2">
              {c.chapters.map((ch) => (
                <li key={ch.position} className="flex flex-col gap-1.5">
                  <span className="flex items-baseline justify-between gap-3 text-sm">
                    <span>
                      <span className="figures mr-2 text-ink-subtle">{String(ch.position).padStart(2, '0')}</span>
                      {ch.title}
                    </span>
                    <span className="figures text-xs text-ink-subtle">
                      {ch.completed}/{ch.total}
                    </span>
                  </span>
                  <ProgressBar
                    value={ch.total ? Math.round((ch.completed / ch.total) * 100) : 0}
                    label={`Chapter ${ch.position} progress`}
                    size="sm"
                    tone={ch.total > 0 && ch.completed === ch.total ? 'success' : 'primary'}
                  />
                </li>
              ))}
            </ul>
          </div>
        </Panel>
      ))}

      <Panel title="Test history" flush>
        {data.attempts.length === 0 ? (
          <p className="px-5 py-5 text-sm text-ink-muted">
            You have not taken a test yet. Each lecture ends with a short one.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] text-sm">
              <caption className="sr-only">Every test you have taken, newest first</caption>
              <thead>
                <tr className="border-b border-rule text-left text-xs uppercase tracking-caps text-ink-subtle">
                  <th scope="col" className="px-5 py-3 font-medium">Lecture</th>
                  <th scope="col" className="px-3 py-3 font-medium">Attempt</th>
                  <th scope="col" className="px-3 py-3 font-medium">Score</th>
                  <th scope="col" className="px-3 py-3 font-medium">Result</th>
                  <th scope="col" className="px-5 py-3 text-right font-medium">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-rule">
                {data.attempts.map((a) => (
                  <tr key={a.id}>
                    <td className="px-5 py-3">
                      <Link
                        href={`/courses/${a.courseSlug}/${a.subChapterId}`}
                        className="hover:text-primary"
                      >
                        <span className="figures mr-2 text-ink-subtle">{a.label}</span>
                        {a.title}
                      </Link>
                    </td>
                    <td className="figures px-3 py-3 text-ink-muted">#{a.attemptNumber}</td>
                    <td className="figures px-3 py-3">
                      {a.correctCount}/{a.total}
                    </td>
                    <td className="px-3 py-3">
                      <Badge tone={a.passed ? 'success' : 'error'}>{a.passed ? 'Passed' : 'Not passed'}</Badge>
                    </td>
                    <td className="px-5 py-3 text-right text-ink-subtle">{shortDate(a.completedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}

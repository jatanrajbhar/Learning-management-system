import { Badge, EmptyState, PageHeader, Panel, PanelList } from '@codeforge/ui';
import { ArrowRight, Clock, PlayCircle } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { DateBlock } from '@/components/date-block';
import { serverJson } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Live classes' };

interface Row {
  id: string;
  title: string;
  status: 'SCHEDULED' | 'LIVE' | 'ENDED' | 'CANCELLED';
  scheduledStartAt: string;
  scheduledDurationMin: number;
  course: { slug: string; title: string };
  recording: { subChapterId: string } | null;
}

const time = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));
const dateLong = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));

/** Live classes of the courses the student subscribes to (SPEC §2.8). */
export default async function LiveClassesPage() {
  const data = await serverJson<{ upcoming: Row[]; past: Row[] }>('/learn/live');
  const upcoming = data?.upcoming ?? [];
  const past = data?.past ?? [];

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Live classes"
        description="Faculty teach live and take questions in the chat. Times are Indian Standard Time; each class is recorded and added to the course."
      />

      <section aria-labelledby="upcoming" className="flex flex-col gap-3">
        <h2 id="upcoming" className="font-sans text-sm font-semibold">
          Coming up
        </h2>
        {upcoming.length ? (
          <ul className="flex flex-col gap-3">
            {upcoming.map((c) => (
              <li key={c.id}>
                <Link
                  href={`/live/${c.id}`}
                  className={`group flex items-center gap-4 rounded-md border bg-surface p-4 hover:border-primary/50 ${c.status === 'LIVE' ? 'border-error/40' : 'border-rule'}`}
                >
                  <DateBlock iso={c.scheduledStartAt} muted={c.status === 'CANCELLED'} />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      {c.status === 'LIVE' ? (
                        <Badge tone="error">
                          <span
                            className="mr-1 inline-block size-1.5 rounded-full bg-error"
                            aria-hidden
                          />
                          Live now
                        </Badge>
                      ) : null}
                      {c.status === 'CANCELLED' ? <Badge>Cancelled</Badge> : null}
                      <span className="text-xs text-ink-subtle">{c.course.title}</span>
                    </span>
                    <span className="font-medium group-hover:text-primary">{c.title}</span>
                    <span className="flex items-center gap-1.5 text-xs text-ink-subtle">
                      <Clock size={12} strokeWidth={1.5} aria-hidden />
                      {time(c.scheduledStartAt)} · {c.scheduledDurationMin} min ·{' '}
                      {dateLong(c.scheduledStartAt)}
                    </span>
                  </span>
                  <ArrowRight
                    size={18}
                    strokeWidth={1.5}
                    aria-hidden
                    className="shrink-0 text-ink-subtle transition-transform duration-150 group-hover:translate-x-0.5"
                  />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            title="No live classes scheduled"
            description="You will receive an email when one is scheduled."
          />
        )}
      </section>

      {past.length ? (
        <Panel title="Earlier classes" flush>
          <PanelList>
            {past.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-3 text-sm md:px-5"
              >
                <span className="flex min-w-0 flex-col">
                  <span>{c.title}</span>
                  <span className="text-xs text-ink-subtle">{dateLong(c.scheduledStartAt)}</span>
                </span>
                {c.recording ? (
                  <Link
                    href={`/courses/${c.course.slug}/${c.recording.subChapterId}`}
                    className="inline-flex items-center gap-1.5 text-primary hover:underline"
                  >
                    <PlayCircle size={16} strokeWidth={1.5} aria-hidden /> Watch recording
                  </Link>
                ) : (
                  <span className="text-xs text-ink-subtle">Recording to follow</span>
                )}
              </li>
            ))}
          </PanelList>
        </Panel>
      ) : null}
    </div>
  );
}

import { Button, ProgressBar } from '@codeforge/ui';
import {
  CircleCheck,
  CirclePlay,
  ClipboardCheck,
  Clock,
  FileText,
  Lock,
  type LucideIcon,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { longDate, type AccessState } from '@/lib/billing';
import { serverJson } from '@/lib/server-api';

type UnlockState = 'completed' | 'open' | 'locked';

interface Outline {
  slug: string;
  title: string;
  subtitle: string | null;
  validityDays: number;
  access: AccessState;
  progress: { completedRequired: number; totalRequired: number; percent: number } | null;
  next: { id: string; label: string; title: string; started: boolean } | null;
  chapters: {
    position: number;
    title: string;
    summary: string | null;
    subChapters: {
      id: string | null;
      position: number;
      title: string;
      kind: string;
      isRequired: boolean;
      durationMinutes: number | null;
      pdfCount: number;
      state: UnlockState;
      videoCompleted: boolean;
      quizPassed: boolean;
    }[];
  }[];
}

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const outline = await serverJson<Outline>(`/learn/courses/${encodeURIComponent(slug)}`);
  return { title: outline?.title ?? 'Course' };
}

type Sub = Outline['chapters'][number]['subChapters'][number];

/** What a row shows: an icon, a word for screen readers, and the action on the right. */
function rowState(
  s: Sub,
  subscribed: boolean,
): {
  icon: LucideIcon;
  tone: string;
  label: string;
  action: string | null;
} {
  if (!subscribed)
    return { icon: Lock, tone: 'text-ink-subtle', label: 'Subscribers only', action: null };
  if (s.state === 'completed')
    return { icon: CircleCheck, tone: 'text-success', label: 'Completed', action: 'Review' };
  if (s.state === 'locked')
    return { icon: Lock, tone: 'text-ink-subtle', label: 'Locked', action: null };
  if (s.videoCompleted && !s.quizPassed)
    return {
      icon: ClipboardCheck,
      tone: 'text-accent-ink',
      label: 'Test to take',
      action: 'Take the test',
    };
  return { icon: CirclePlay, tone: 'text-primary', label: 'Open', action: 'Watch' };
}

/**
 * Course outline (SPEC §2.2, §2.5). Without an active subscription it shows titles and durations
 * only, with "Subscribe". Subscribers see their progress; sub-chapters open one after another.
 */
export default async function CoursePage({ params }: { params: Params }) {
  const { slug } = await params;
  const outline = await serverJson<Outline>(`/learn/courses/${encodeURIComponent(slug)}`);
  if (!outline) notFound();
  const { access, progress, next } = outline;
  const subscribed = access.active;
  const all = outline.chapters.flatMap((c) => c.subChapters);
  const minutes = all.reduce((t, s) => t + (s.durationMinutes ?? 0), 0);
  const pdfs = all.reduce((t, s) => t + s.pdfCount, 0);
  const tests = all.filter((s) => s.isRequired).length;

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-2">
        <p className="eyebrow">
          <Link href="/courses" className="hover:text-ink">
            Courses
          </Link>
        </p>
        <h1 className="text-2xl md:text-3xl">{outline.title}</h1>
        {outline.subtitle ? (
          <p className="max-w-reading text-ink-muted">{outline.subtitle}</p>
        ) : null}
      </header>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="flex min-w-0 flex-col gap-5">
          {outline.chapters.map((chapter) => {
            const req = chapter.subChapters.filter((s) => s.isRequired);
            const done = req.filter((s) => s.state === 'completed').length;
            return (
              <section
                key={chapter.position}
                aria-labelledby={`ch-${chapter.position}`}
                className="overflow-hidden rounded-md border border-rule bg-surface"
              >
                <header className="flex items-start gap-4 border-b border-rule px-4 py-4 md:px-5">
                  <span className="figures mt-0.5 text-sm text-accent-ink">
                    {String(chapter.position).padStart(2, '0')}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <h2 id={`ch-${chapter.position}`} className="text-lg">
                      {chapter.title}
                    </h2>
                    {chapter.summary ? (
                      <p className="text-sm text-ink-muted">{chapter.summary}</p>
                    ) : null}
                  </div>
                  {subscribed && req.length ? (
                    <span
                      className={`figures shrink-0 text-xs ${done === req.length ? 'text-success' : 'text-ink-subtle'}`}
                    >
                      {done}/{req.length}
                    </span>
                  ) : null}
                </header>
                <ol className="divide-y divide-rule">
                  {chapter.subChapters.map((s) => {
                    const label = `${chapter.position}.${s.position}`;
                    const st = rowState(s, subscribed);
                    const Icon = st.icon;
                    const openable = subscribed && s.id && s.state !== 'locked';
                    const isNext = next?.id === s.id;
                    const body = (
                      <>
                        <Icon
                          size={20}
                          strokeWidth={1.5}
                          aria-hidden
                          className={`shrink-0 ${st.tone}`}
                        />
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span
                            className={`text-sm ${s.state === 'locked' && subscribed ? 'text-ink-muted' : 'text-ink'}`}
                          >
                            <span className="figures mr-2 text-ink-subtle">{label}</span>
                            {s.title}
                            <span className="sr-only"> ({st.label})</span>
                          </span>
                          <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-subtle">
                            {s.durationMinutes ? (
                              <span className="inline-flex items-center gap-1">
                                <Clock size={12} strokeWidth={1.5} aria-hidden />
                                <span className="figures">{s.durationMinutes} min</span>
                              </span>
                            ) : null}
                            {s.pdfCount ? (
                              <span className="inline-flex items-center gap-1">
                                <FileText size={12} strokeWidth={1.5} aria-hidden />
                                {s.pdfCount} PDF{s.pdfCount > 1 ? 's' : ''}
                              </span>
                            ) : null}
                            {!s.isRequired ? <span>Optional</span> : null}
                            {st.label === 'Test to take' ? (
                              <span className="text-accent-ink">Test to take</span>
                            ) : null}
                          </span>
                        </span>
                        {openable && st.action ? (
                          <span
                            className={`hidden shrink-0 text-sm sm:inline ${isNext ? 'font-medium text-primary' : 'text-ink-subtle group-hover:text-primary'}`}
                          >
                            {st.action}
                          </span>
                        ) : null}
                      </>
                    );
                    return (
                      <li key={s.position}>
                        {openable ? (
                          <Link
                            href={`/courses/${outline.slug}/${s.id}`}
                            className={`group flex items-center gap-4 px-4 py-3.5 hover:bg-sunken/50 md:px-5 ${isNext ? 'bg-primary-tint/50' : ''}`}
                          >
                            {body}
                          </Link>
                        ) : (
                          <div className="flex items-center gap-4 px-4 py-3.5 md:px-5">{body}</div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </section>
            );
          })}
        </div>

        <aside
          aria-label="Your course"
          className="flex flex-col gap-5 rounded-md border border-rule bg-surface p-5 lg:sticky lg:top-8"
        >
          {subscribed && progress ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-semibold">Your progress</span>
                <span className="figures text-sm">{progress.percent}%</span>
              </div>
              <ProgressBar
                value={progress.percent}
                label="Course progress"
                tone={progress.percent === 100 ? 'success' : 'primary'}
              />
              <p className="text-xs text-ink-subtle">
                {progress.completedRequired} of {progress.totalRequired} sub-chapters complete
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">Subscribe to begin</span>
              <p className="text-sm text-ink-muted">
                Lectures, study PDFs and tests open with a subscription of {outline.validityDays}{' '}
                days.
              </p>
            </div>
          )}

          {subscribed ? (
            next ? (
              <Button asChild className="h-auto w-full gap-2 py-2.5 whitespace-normal">
                <Link href={`/courses/${outline.slug}/${next.id}`}>
                  <CirclePlay size={18} strokeWidth={1.5} aria-hidden />
                  {next.started ? 'Continue' : 'Start'} {next.label}
                </Link>
              </Button>
            ) : (
              <Button asChild variant="secondary" className="w-full">
                <Link href="/certificates">Your certificate</Link>
              </Button>
            )
          ) : (
            <Button asChild className="w-full">
              <Link href={`/checkout?course=${outline.slug}`}>Subscribe</Link>
            </Button>
          )}

          <dl className="grid grid-cols-3 gap-3 border-t border-rule pt-4 text-center">
            {[
              ['Lectures', all.length],
              minutes < 60 ? ['Minutes', minutes] : ['Hours', (minutes / 60).toFixed(1)],
              ['PDFs', pdfs],
            ].map(([k, v]) => (
              <div key={k} className="flex flex-col gap-0.5">
                <dd className="figures text-lg text-ink">{v}</dd>
                <dt className="text-xs text-ink-subtle">{k}</dt>
              </div>
            ))}
          </dl>

          <ul className="flex flex-col gap-2 border-t border-rule pt-4 text-xs text-ink-muted">
            <li>A short test after each lecture: {tests} in all.</li>
            <li>Each sub-chapter opens when the one before is complete.</li>
            {subscribed && access.validUntil ? (
              <li>
                Access until {longDate(access.validUntil)}
                {access.canRenew ? (
                  <>
                    {' · '}
                    <Link
                      href={`/checkout?course=${outline.slug}`}
                      className="text-primary hover:underline"
                    >
                      Renew
                    </Link>
                  </>
                ) : null}
              </li>
            ) : null}
          </ul>
        </aside>
      </div>
    </div>
  );
}

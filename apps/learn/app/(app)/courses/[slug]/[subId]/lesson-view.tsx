'use client';

import { cn, ProgressBar } from '@codeforge/ui';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleCheck,
  CirclePlay,
  FileText,
  Lock,
  MessageCircleQuestion,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { LecturePlayer } from '@/components/player/lecture-player';
import { LessonNotes } from './lesson-notes';
import { QuizPanel, type QuizInfo } from './quiz-panel';

type UnlockState = 'completed' | 'open' | 'locked';

export interface SubChapterView {
  id: string;
  label: string;
  title: string;
  summary: string | null;
  kind: string;
  isRequired: boolean;
  course: { slug: string; title: string };
  chapter: { position: number; title: string };
  video: { durationSec: number; ready: boolean } | null;
  resources: { id: string; title: string; pageCount: number | null }[];
  progress: {
    furthestPositionSec: number;
    lastPositionSec: number;
    watchedPercent: number;
    videoCompleted: boolean;
    quizPassed: boolean;
    completed: boolean;
    rewatchRequired: boolean;
  };
  quiz: QuizInfo | null;
  nav: {
    previous: { id: string; label: string; title: string; state: UnlockState } | null;
    next: { id: string; label: string; title: string; state: UnlockState } | null;
  };
  outline: {
    id: string;
    label: string;
    title: string;
    chapterPosition: number;
    chapterTitle: string;
    isRequired: boolean;
    state: UnlockState;
  }[];
}

const STATE_ICON = {
  completed: <CircleCheck size={16} strokeWidth={1.5} aria-hidden className="text-success" />,
  open: <CirclePlay size={16} strokeWidth={1.5} aria-hidden className="text-primary" />,
  locked: <Lock size={14} strokeWidth={1.5} aria-hidden className="text-ink-subtle" />,
};
const STATE_LABEL = { completed: 'completed', open: 'open', locked: 'locked' };

/** Watch → Test → Next: where the student is within this sub-chapter. */
function Steps({
  watched,
  passed,
  hasQuiz,
  nextOpen,
}: {
  watched: boolean;
  passed: boolean;
  hasQuiz: boolean;
  nextOpen: boolean;
}) {
  const steps = [
    { label: 'Watch the lecture', short: 'Watch', done: watched },
    ...(hasQuiz ? [{ label: 'Pass the test', short: 'Test', done: passed }] : []),
    {
      label: 'Next sub-chapter opens',
      short: 'Next',
      done: nextOpen && watched && (passed || !hasQuiz),
    },
  ];
  const current = steps.findIndex((s) => !s.done);
  return (
    <ol
      className={cn('grid gap-2', steps.length === 3 ? 'grid-cols-3' : 'grid-cols-2')}
      aria-label="Steps for this sub-chapter"
    >
      {steps.map((s, i) => (
        <li
          key={s.label}
          aria-current={i === current ? 'step' : undefined}
          className={cn(
            'flex items-center gap-2 rounded-sm border px-2.5 py-2 text-xs sm:gap-2.5 sm:px-3 sm:text-sm',
            s.done
              ? 'border-success/30 bg-success-tint text-success'
              : i === current
                ? 'border-primary/40 bg-primary-tint text-primary'
                : 'border-rule text-ink-subtle',
          )}
        >
          <span
            className={cn(
              'flex size-5 shrink-0 items-center justify-center rounded-full text-xs',
              s.done
                ? 'bg-success text-white'
                : i === current
                  ? 'bg-primary text-ink-inverse'
                  : 'border border-rule-strong',
            )}
          >
            {s.done ? (
              <Check size={12} strokeWidth={2} aria-hidden />
            ) : (
              <span className="figures">{i + 1}</span>
            )}
          </span>
          <span className="hidden sm:inline">{s.label}</span>
          <span className="sm:hidden" aria-hidden>
            {s.short}
          </span>
          <span className="sr-only sm:hidden">{s.label}</span>
          {s.done ? <span className="sr-only"> (done)</span> : null}
        </li>
      ))}
    </ol>
  );
}

export function LessonView({ view }: { view: SubChapterView }) {
  const router = useRouter();
  const [videoCompleted, setVideoCompleted] = useState(view.progress.videoCompleted);
  /** The playhead, shared with the notes panel so a note can be pinned to a moment. */
  const positionRef = useRef(0);
  const base = `/courses/${view.course.slug}`;
  const next = view.nav.next && view.nav.next.state !== 'locked' ? view.nav.next : null;
  const chapters = [...new Set(view.outline.map((o) => o.chapterPosition))];
  const required = view.outline.filter((o) => o.isRequired);
  const percent = required.length
    ? Math.round((required.filter((o) => o.state === 'completed').length / required.length) * 100)
    : 0;

  return (
    <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_18rem]">
      <div className="flex min-w-0 flex-col gap-6">
        <header className="flex flex-col gap-2">
          <p className="eyebrow flex flex-wrap gap-x-2">
            <Link href={base} className="hover:text-ink">
              {view.course.title}
            </Link>
            <span aria-hidden>/</span>
            <span>
              Chapter {view.chapter.position} · {view.chapter.title}
            </span>
          </p>
          <h1 className="text-2xl md:text-3xl">
            <span className="figures mr-3 text-ink-subtle">{view.label}</span>
            {view.title}
          </h1>
          {view.summary ? <p className="max-w-reading text-ink-muted">{view.summary}</p> : null}
        </header>

        {view.isRequired ? (
          <Steps
            watched={videoCompleted}
            passed={Boolean(view.quiz?.passed) || view.progress.quizPassed}
            hasQuiz={Boolean(view.quiz)}
            nextOpen={Boolean(next) || !view.nav.next}
          />
        ) : null}

        <section aria-label="Lecture" className="flex flex-col gap-3">
          {view.video?.ready ? (
            <LecturePlayer
              subChapterId={view.id}
              title={view.title}
              initialWatchedPercent={view.progress.watchedPercent}
              positionRef={positionRef}
              onProgress={(p) => {
                if (p.videoCompleted && !videoCompleted) {
                  setVideoCompleted(true);
                  router.refresh();
                }
              }}
            />
          ) : (
            <div className="flex aspect-video items-center justify-center rounded-md border border-dashed border-rule-strong bg-sunken text-sm text-ink-subtle">
              The lecture video for this sub-chapter is being prepared.
            </div>
          )}
          {videoCompleted ? (
            <p className="flex items-center gap-2 text-sm text-success">
              <CircleCheck size={16} strokeWidth={1.5} aria-hidden />
              Lecture watched{view.quiz && !view.quiz.passed ? ' — the test is open below.' : '.'}
            </p>
          ) : null}
        </section>

        <LessonNotes subChapterId={view.id} positionRef={positionRef} />

        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-muted">
          <MessageCircleQuestion size={16} strokeWidth={1.5} aria-hidden />
          Something unclear?
          <Link
            href={`/doubts?lecture=${view.id}`}
            className="text-primary underline underline-offset-4"
          >
            Ask the faculty about this lecture
          </Link>
        </p>

        {view.resources.length ? (
          <section className="flex flex-col gap-3" aria-labelledby="pdfs">
            <h2 id="pdfs" className="font-sans text-sm font-semibold">
              Study PDFs
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              {view.resources.map((r) => (
                <li key={r.id}>
                  <Link
                    href={`${base}/${view.id}/pdf/${r.id}`}
                    className="group flex items-center gap-3 rounded-md border border-rule bg-surface px-4 py-3 hover:border-primary/50"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-sm bg-accent-tint text-accent-ink">
                      <FileText size={18} strokeWidth={1.5} aria-hidden />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium group-hover:text-primary">
                        {r.title}
                      </span>
                      {r.pageCount ? (
                        <span className="figures text-xs text-ink-subtle">{r.pageCount} pages</span>
                      ) : null}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {view.quiz ? (
          <section
            className="flex flex-col gap-4 rounded-md border border-rule bg-surface p-4 md:p-6"
            aria-labelledby="test"
          >
            <h2 id="test" className="text-xl">
              Test
            </h2>
            <QuizPanel
              subChapterId={view.id}
              quiz={view.quiz}
              videoCompleted={videoCompleted}
              next={
                next ? { href: `${base}/${next.id}`, label: `${next.label} ${next.title}` } : null
              }
            />
          </section>
        ) : null}

        <nav aria-label="Sub-chapters" className="grid gap-3 sm:grid-cols-2">
          {view.nav.previous ? (
            <Link
              href={`${base}/${view.nav.previous.id}`}
              className="group flex flex-col gap-1 rounded-md border border-rule px-4 py-3 hover:border-primary/50"
            >
              <span className="flex items-center gap-1.5 text-xs text-ink-subtle">
                <ArrowLeft size={14} strokeWidth={1.5} aria-hidden /> Previous
              </span>
              <span className="truncate text-sm group-hover:text-primary">
                <span className="figures mr-2 text-ink-subtle">{view.nav.previous.label}</span>
                {view.nav.previous.title}
              </span>
            </Link>
          ) : (
            <span className="hidden sm:block" />
          )}
          {view.nav.next ? (
            next ? (
              <Link
                href={`${base}/${next.id}`}
                className="group flex flex-col items-end gap-1 rounded-md border border-rule px-4 py-3 text-right hover:border-primary/50"
              >
                <span className="flex items-center gap-1.5 text-xs text-ink-subtle">
                  Next <ArrowRight size={14} strokeWidth={1.5} aria-hidden />
                </span>
                <span className="max-w-full truncate text-sm text-primary">
                  <span className="figures mr-2 text-ink-subtle">{next.label}</span>
                  {next.title}
                </span>
              </Link>
            ) : (
              <div className="flex flex-col items-end gap-1 rounded-md border border-dashed border-rule px-4 py-3 text-right">
                <span className="flex items-center gap-1.5 text-xs text-ink-subtle">
                  <Lock size={12} strokeWidth={1.5} aria-hidden /> Next
                </span>
                <span className="text-sm text-ink-subtle">
                  {view.nav.next.label} opens after you pass this test
                </span>
              </div>
            )
          ) : null}
        </nav>
      </div>

      <aside
        aria-label="Course map"
        className="flex flex-col self-start overflow-hidden rounded-md border border-rule bg-surface xl:sticky xl:top-8"
      >
        <div className="flex flex-col gap-2 border-b border-rule px-4 py-4">
          <Link href={base} className="text-sm font-semibold hover:text-primary">
            {view.course.title}
          </Link>
          <ProgressBar
            value={percent}
            label="Course progress"
            size="sm"
            tone={percent === 100 ? 'success' : 'primary'}
          />
          <span className="figures text-xs text-ink-subtle">{percent}% complete</span>
        </div>
        <div className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto px-2 py-3">
          {chapters.map((c) => {
            const items = view.outline.filter((o) => o.chapterPosition === c);
            return (
              <div key={c} className="flex flex-col gap-1">
                <span className="eyebrow px-2">
                  {String(c).padStart(2, '0')} — {items[0]?.chapterTitle}
                </span>
                <ol className="flex flex-col">
                  {items.map((o) => {
                    const current = o.id === view.id;
                    const body = (
                      <>
                        <span className="mt-0.5 flex w-4 shrink-0 justify-center">
                          {STATE_ICON[o.state]}
                        </span>
                        <span className="figures w-7 shrink-0 text-ink-subtle">{o.label}</span>
                        <span className="min-w-0">{o.title}</span>
                        <span className="sr-only">({STATE_LABEL[o.state]})</span>
                      </>
                    );
                    return (
                      <li key={o.id}>
                        {o.state === 'locked' ? (
                          <span className="flex gap-2 px-2 py-1.5 text-sm text-ink-subtle">
                            {body}
                          </span>
                        ) : (
                          <Link
                            href={`${base}/${o.id}`}
                            aria-current={current ? 'page' : undefined}
                            className={cn(
                              'flex gap-2 rounded-sm px-2 py-1.5 text-sm',
                              current
                                ? 'bg-primary-tint font-medium text-primary'
                                : 'hover:bg-sunken',
                            )}
                          >
                            {body}
                          </Link>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
}

import { Button, EmptyState } from '@codeforge/ui';
import { formatInr } from '@codeforge/validation';
import { ArrowRight, BookOpen, CalendarDays, Clock, ListChecks } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/page-header';
import { getCourses } from '@/lib/api';
import { formatDuration, plural } from '@/lib/site';

// Must be a literal for Next.js; keep in step with REVALIDATE_SECONDS in lib/api.ts.
export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Courses',
  description:
    'Courses in full-stack web development — JavaScript, React, Node.js and SQL — with a test after every lesson.',
  alternates: { canonical: '/courses' },
};

export default async function CoursesPage() {
  const courses = await getCourses();
  return (
    <>
      <PageHeader eyebrow="Courses" title="Recorded courses on full-stack web development">
        Each course is recorded in short sub-chapters that open in order, with a test after every
        video and scheduled live classes for questions.
      </PageHeader>
      <div className="mx-auto max-w-page px-4 py-10 md:px-8 md:py-14">
        {courses.length === 0 ? (
          <EmptyState
            title="Course details are being updated"
            description="Please check back shortly, or ask us a question."
          />
        ) : (
          <ul className="flex flex-col gap-6">
            {courses.map((c, i) => {
              const facts = [
                {
                  icon: BookOpen,
                  text: `${plural(c.stats.chapters, 'chapter')}, ${plural(c.stats.subChapters, 'sub-chapter')}`,
                },
                { icon: Clock, text: `${formatDuration(c.stats.recordedMinutes)} recorded` },
                {
                  icon: ListChecks,
                  text: `${c.stats.questionsPerTest}-question test after each video`,
                },
                { icon: CalendarDays, text: `${c.validityDays} days of access` },
              ];
              return (
                <li
                  key={c.slug}
                  className="grid overflow-hidden rounded-md border border-rule bg-surface lg:grid-cols-[minmax(0,1fr)_20rem]"
                >
                  <div className="flex flex-col gap-5 p-6 md:p-8">
                    <p className="figures text-xs uppercase tracking-caps text-accent-ink">
                      Course {String(i + 1).padStart(2, '0')}
                    </p>
                    <div className="flex flex-col gap-2">
                      <h2 className="text-2xl md:text-[1.75rem]">
                        <Link href={`/courses/${c.slug}`} className="hover:text-primary">
                          {c.title}
                        </Link>
                      </h2>
                      {c.subtitle ? <p className="text-ink-muted">{c.subtitle}</p> : null}
                    </div>
                    <ul className="grid gap-x-6 gap-y-2.5 text-sm text-ink-muted sm:grid-cols-2">
                      {facts.map(({ icon: Icon, text }) => (
                        <li key={text} className="flex items-center gap-2">
                          <Icon
                            size={16}
                            strokeWidth={1.5}
                            className="shrink-0 text-primary"
                            aria-hidden
                          />
                          {text}
                        </li>
                      ))}
                    </ul>
                    {c.plannedChapters.length ? (
                      <p className="text-sm text-ink-subtle">
                        {plural(c.plannedChapters.length, 'more chapter', 'more chapters')} in
                        preparation, added as they are recorded.
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-col justify-between gap-6 border-t border-rule bg-sunken p-6 md:p-8 lg:border-l lg:border-t-0">
                    <div className="flex flex-col gap-1">
                      <p className="text-sm text-ink-subtle">Course fee</p>
                      <p className="figures text-3xl text-ink">{formatInr(c.price.totalPaise)}</p>
                      <p className="text-sm text-ink-subtle">including GST at 18%</p>
                    </div>
                    <div className="flex flex-col gap-2">
                      <Button asChild>
                        <Link href={`/courses/${c.slug}`}>
                          Curriculum and details
                          <ArrowRight size={16} strokeWidth={1.5} aria-hidden />
                        </Link>
                      </Button>
                      <Button asChild variant="ghost" size="sm">
                        <Link href="/pricing">Price breakup and coupons</Link>
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Badge,
  Button,
} from '@codeforge/ui';
import { formatInr } from '@codeforge/validation';
import {
  Award,
  CalendarDays,
  Check,
  CirclePlay,
  ClipboardCheck,
  Radio,
  Receipt,
} from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FacultyPhoto } from '@/components/faculty-photo';
import { getCourse } from '@/lib/api';
import { JsonLd } from '@/lib/json-ld';
import { enrolUrl, formatDuration, plural, SITE_URL } from '@/lib/site';

// Must be a literal for Next.js; keep in step with REVALIDATE_SECONDS in lib/api.ts.
export const revalidate = 300;

type Params = Promise<{ slug: string }>;

/**
 * Rendered on the first visit, then cached and refreshed every five minutes (ISR). Nothing is
 * prerendered at build time, so building does not depend on the API being reachable (Docker).
 */
export const dynamicParams = true;
export function generateStaticParams() {
  return [];
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const course = await getCourse((await params).slug);
  if (!course) return { title: 'Course not found' };
  return {
    title: course.title,
    description: course.subtitle ?? course.description,
    alternates: { canonical: `/courses/${course.slug}` },
    openGraph: {
      title: course.title,
      description: course.subtitle ?? course.description,
      url: `/courses/${course.slug}`,
    },
  };
}

const minutes = (sec: number | null) => (sec ? `${Math.round(sec / 60)} min` : '—');

export default async function CoursePage({ params }: { params: Params }) {
  const course = await getCourse((await params).slug);
  if (!course) notFound();

  const facts = [
    { icon: Radio, term: 'Format', value: 'Recorded lectures, with live classes' },
    {
      icon: CirclePlay,
      term: 'Recorded so far',
      value: `${plural(course.stats.chapters, 'chapter')} · ${plural(course.stats.subChapters, 'lecture')}`,
    },
    {
      icon: ClipboardCheck,
      term: 'Tests',
      value: `${course.stats.questionsPerTest} of ${course.stats.questionPool} questions; ${course.stats.passMark} correct to continue`,
    },
    { icon: CalendarDays, term: 'Access', value: `${course.validityDays} days from payment` },
    { icon: Award, term: 'Certificate', value: 'On completion, verifiable online' },
    { icon: Receipt, term: 'Fee', value: `${formatInr(course.price.totalPaise)} including GST` },
  ];

  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'Course',
          name: course.title,
          description: course.description,
          url: `${SITE_URL}/courses/${course.slug}`,
          inLanguage: 'en-IN',
          provider: {
            '@type': 'EducationalOrganization',
            name: 'Webwright Academy',
            sameAs: SITE_URL,
          },
          offers: {
            '@type': 'Offer',
            category: 'Paid',
            price: (course.price.totalPaise / 100).toFixed(2),
            priceCurrency: 'INR',
            url: `${SITE_URL}/pricing`,
          },
          hasCourseInstance: {
            '@type': 'CourseInstance',
            courseMode: ['online', 'blended'],
            courseWorkload: `PT${course.stats.recordedMinutes}M`,
          },
        }}
      />

      <div className="mx-auto grid max-w-page gap-10 px-4 pb-20 pt-10 md:px-8 md:pt-16 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-14">
        <div className="flex min-w-0 flex-col gap-12">
          <header className="flex flex-col gap-4">
            <p className="eyebrow">
              <Link href="/courses" className="hover:text-ink">
                Courses
              </Link>
            </p>
            <h1 className="text-3xl md:text-4xl">{course.title}</h1>
            {course.subtitle ? (
              <p className="prose-reading text-lg text-ink-muted">{course.subtitle}</p>
            ) : null}
            <p className="prose-reading text-ink">{course.description}</p>
          </header>

          <section aria-labelledby="facts-title" className="flex flex-col gap-4">
            <h2 id="facts-title" className="sr-only">
              At a glance
            </h2>
            <dl className="grid gap-px overflow-hidden rounded-md border border-rule bg-rule sm:grid-cols-2 lg:grid-cols-3">
              {facts.map(({ icon: Icon, term, value }) => (
                <div key={term} className="flex min-w-0 flex-col gap-0.5 bg-surface p-4 pl-12">
                  <dt className="relative text-xs text-ink-subtle">
                    <Icon
                      size={20}
                      strokeWidth={1.5}
                      aria-hidden
                      className="absolute -left-8 top-0.5 text-primary"
                    />
                    {term}
                  </dt>
                  <dd className="text-sm text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section aria-labelledby="curriculum-title" className="flex flex-col gap-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-col gap-2">
                <p className="eyebrow flex items-baseline gap-2">
                  <span className="text-accent-ink">01</span>
                  <span aria-hidden>—</span>
                  <span>Curriculum</span>
                </p>
                <h2 id="curriculum-title" className="text-2xl md:text-3xl">
                  Chapters and lectures
                </h2>
              </div>
              <p className="text-sm text-ink-subtle">
                {course.stats.subChapters} lectures · {formatDuration(course.stats.recordedMinutes)}
              </p>
            </div>
            <Accordion
              type="multiple"
              defaultValue={course.chapters.slice(0, 1).map((c) => String(c.position))}
              className="overflow-hidden rounded-md border border-rule bg-surface"
            >
              {course.chapters.map((chapter) => (
                <AccordionItem
                  key={chapter.position}
                  value={String(chapter.position)}
                  className="border-b border-rule last:border-b-0"
                >
                  <AccordionTrigger className="px-4 md:px-5">
                    <span className="flex min-w-0 items-baseline gap-3 text-left">
                      <span className="figures text-sm text-accent-ink">
                        {String(chapter.position).padStart(2, '0')}
                      </span>
                      <span className="flex flex-col gap-0.5">
                        <span className="font-serif text-lg">{chapter.title}</span>
                        <span className="text-xs font-normal text-ink-subtle">
                          {chapter.subChapters.length} lectures ·{' '}
                          {formatDuration(
                            Math.round(
                              chapter.subChapters.reduce((t, s) => t + (s.durationSec ?? 0), 0) /
                                60,
                            ),
                          )}
                        </span>
                      </span>
                    </span>
                  </AccordionTrigger>
                  <AccordionContent className="px-4 md:px-5">
                    {chapter.summary ? (
                      <p className="pb-3 text-sm text-ink-muted">{chapter.summary}</p>
                    ) : null}
                    <ol className="flex flex-col divide-y divide-rule border-t border-rule">
                      {chapter.subChapters.map((s) => (
                        <li key={s.position} className="flex items-center gap-3 py-2.5 text-sm">
                          <CirclePlay
                            size={16}
                            strokeWidth={1.5}
                            aria-hidden
                            className="shrink-0 text-ink-subtle"
                          />
                          <span className="figures w-8 shrink-0 text-ink-subtle">
                            {chapter.position}.{s.position}
                          </span>
                          <span className="min-w-0 flex-1">{s.title}</span>
                          <span className="figures shrink-0 text-ink-subtle">
                            {minutes(s.durationSec)}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>

            {course.plannedChapters.length ? (
              <div className="flex flex-col gap-3 rounded-md border border-dashed border-rule-strong p-5">
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="font-sans text-sm font-semibold">Coming next</h3>
                  <Badge>Added as recorded</Badge>
                </div>
                <p className="text-sm text-ink-muted">
                  Added to the course for every student whose access is current.
                </p>
                <ol className="grid gap-x-8 gap-y-1.5 text-sm text-ink-muted sm:grid-cols-2">
                  {course.plannedChapters.map((title, i) => (
                    <li key={title} className="flex gap-3">
                      <span className="figures w-6 shrink-0 text-ink-subtle">
                        {String(course.chapters.length + i + 1).padStart(2, '0')}
                      </span>
                      {title}
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
          </section>

          {course.faculty.length ? (
            <section aria-labelledby="faculty-title" className="flex flex-col gap-5">
              <div className="flex flex-col gap-2">
                <p className="eyebrow flex items-baseline gap-2">
                  <span className="text-accent-ink">02</span>
                  <span aria-hidden>—</span>
                  <span>Faculty</span>
                </p>
                <h2 id="faculty-title" className="text-2xl md:text-3xl">
                  Your teachers
                </h2>
              </div>
              <ul className="grid gap-6 sm:grid-cols-2">
                {course.faculty.map((f) => (
                  <li key={f.slug} className="flex items-center gap-4">
                    <FacultyPhoto name={f.name} photoUrl={f.photoUrl} className="w-24 shrink-0" />
                    <div>
                      <p className="font-serif text-lg font-semibold">{f.name}</p>
                      <p className="text-sm text-ink-muted">{f.designation}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>

        <aside aria-label="Enrol" className="lg:row-start-1 lg:col-start-2">
          <div className="flex flex-col gap-5 rounded-md border border-rule bg-surface p-5 lg:sticky lg:top-24 md:p-6">
            <div className="flex flex-col gap-1">
              <p className="figures text-3xl text-ink">{formatInr(course.price.totalPaise)}</p>
              <p className="text-sm text-ink-subtle">
                including GST · {course.validityDays} days of access
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <Button asChild size="lg">
                <a href={enrolUrl(course.slug)}>Enrol</a>
              </Button>
              <Button asChild variant="secondary">
                <Link href="/pricing">Price breakup and coupons</Link>
              </Button>
            </div>
            <ul className="flex flex-col gap-2.5 border-t border-rule pt-4 text-sm">
              {[
                'Every recorded lecture and study PDF',
                'A test after each lecture',
                'Live classes and their recordings',
                'Verifiable certificate',
                'GST invoice by email',
              ].map((item) => (
                <li key={item} className="flex gap-2.5">
                  <Check
                    size={16}
                    strokeWidth={1.5}
                    aria-hidden
                    className="mt-0.5 shrink-0 text-success"
                  />
                  {item}
                </li>
              ))}
            </ul>
            <p className="border-t border-rule pt-4 text-xs text-ink-subtle">
              Cancel within 7 days if you have watched no more than 10% of the course —{' '}
              <Link href="/legal/refund" className="text-primary underline underline-offset-4">
                Refund Policy
              </Link>
              .
            </p>
          </div>
        </aside>
      </div>
    </>
  );
}

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Button,
  Markdown,
} from '@codeforge/ui';
import { Reveal, ScrollProgressRule } from '@codeforge/ui/motion';
import type { Metadata } from 'next';
import Link from 'next/link';
import { FacultyPhoto } from '@/components/faculty-photo';
import { AudienceRows, ContentsList, MethodSteps, OutcomesList } from '@/components/home-animated';
import { LazyEnquiryForm } from '@/components/lazy-enquiry-form';
import { Section, SectionLink } from '@/components/page-header';
import { StudyScene } from '@/components/study-scene';
import { WorkedCase } from '@/components/worked-case';
import { getCourses, getFaculty, getFaqs } from '@/lib/api';
import { JsonLd } from '@/lib/json-ld';
import { SITE_URL } from '@/lib/site';

// Must be a literal for Next.js; keep in step with REVALIDATE_SECONDS in lib/api.ts.
export const revalidate = 300;

export const metadata: Metadata = {
  alternates: { canonical: '/' },
};

const AUDIENCE = [
  {
    who: 'Aspiring developers',
    use: 'A path from first principles to a deployed app, without the gaps of scattered tutorials.',
  },
  {
    who: 'Career switchers',
    use: 'A structured route into software, with tests that show you what you really know.',
  },
  {
    who: 'Computer science students',
    use: 'The practical stack behind the theory: browsers, frameworks, APIs and databases.',
  },
  {
    who: 'Bootcamp graduates',
    use: 'Depth on the parts bootcamps rush: async JavaScript, state, SQL and security.',
  },
  { who: 'Working developers', use: 'A structured way to round out one side of the stack.' },
];

const OUTCOMES = [
  'Build and deploy a full-stack application, from the first commit to a live URL.',
  'Explain how the browser parses HTML, builds the DOM and how React renders components into it.',
  'Debug asynchronous JavaScript: promises, async/await and the event loop.',
  'Manage state in React with hooks, and know when an effect is and is not needed.',
  'Design a REST API with Node.js and Express, with validation and proper status codes.',
  'Model a relational schema and write SQL queries, joins and transactions against it.',
  'Add authentication, write tests, and ship with Docker and a CI pipeline.',
];

export default async function HomePage() {
  const [courses, faculty, faqs] = await Promise.all([getCourses(), getFaculty(), getFaqs()]);
  const course = courses[0];
  const teaserFaqs = faqs.flatMap((c) => c.faqs).slice(0, 5);
  const curriculumHref = course ? `/courses/${course.slug}` : '/courses';

  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'EducationalOrganization',
          name: 'Webwright Academy',
          url: SITE_URL,
          description: 'Courses on full-stack web development for aspiring and working developers.',
        }}
      />

      <ScrollProgressRule />

      <StudyScene
        curriculumHref={curriculumHref}
        lectureNote={
          course
            ? `${course.stats.subChapters} recorded lectures so far, ${(course.stats.recordedMinutes / 60).toFixed(1)} hours of teaching.`
            : 'Recorded lectures, taught concept by concept.'
        }
        figures={
          course
            ? [
                { value: String(course.stats.subChapters), label: 'recorded lectures' },
                { value: (course.stats.recordedMinutes / 60).toFixed(1), label: 'hours of teaching' },
                { value: String(course.stats.questionsPerTest), label: 'questions per test' },
                { value: String(course.validityDays), label: 'days of access' },
              ]
            : []
        }
      />

      <WorkedCase
        intro={
          <p>
            Full-stack means you can build a feature all the way through. Take one small feature,
            adding a task to a to-do list, and see the code you will write for it at each layer.
          </p>
        }
      />

      <Reveal direction="up" amount={0.1}>
        <Section
          id="audience"
          number={2}
          label="Who it is for"
          title="For the people who want to build for the web, end to end"
        >
          <AudienceRows rows={AUDIENCE} />
        </Section>
      </Reveal>

      <Section
        id="method"
        number={3}
        tone="band"
        label="How the course works"
        title="Watch, test, progress, certificate"
        intro="Recorded lectures in order, with live classes for questions. Each lecture ends with a short test, and passing it opens the next."
      >
        <MethodSteps />
      </Section>

      {course ? (
        <Section
          id="curriculum"
          number={4}
          label="Contents"
          title={course.title}
          intro={`${course.chapters.length} of ${course.chapters.length + course.plannedChapters.length} chapters are recorded. The rest are added as they are ready, for every student whose access is current.`}
          action={<SectionLink href={curriculumHref}>Every sub-chapter</SectionLink>}
        >
          <ContentsList
            chapters={course.chapters.map((c) => ({
              position: c.position,
              title: c.title,
              lectures: c.subChapters.length,
            }))}
            planned={course.plannedChapters}
          />
        </Section>
      ) : null}

      <Section
        id="outcomes"
        number={5}
        tone="sunken"
        label="What you will be able to do"
        title="By the end of the full course"
        side
      >
        <OutcomesList items={OUTCOMES} />
      </Section>

      {faculty.length ? (
        <Reveal direction="up" amount={0.1}>
          <Section
            id="faculty"
            number={6}
            label="Faculty"
            title="Taught by working engineers"
            intro="Each profile on the faculty page sets out the engineering experience behind it and the chapters that person teaches."
            side
            action={<SectionLink href="/faculty">About the faculty</SectionLink>}
          >
            <ul className="grid gap-x-6 gap-y-10 sm:grid-cols-2 xl:grid-cols-3">
              {faculty.map((f) => (
                <li key={f.slug} className="group flex flex-col gap-4">
                  <div className="overflow-hidden rounded-sm">
                    <FacultyPhoto
                      name={f.name}
                      photoUrl={f.photoUrl}
                      className="transition-transform duration-500 group-hover:scale-[1.02]"
                    />
                  </div>
                  <div className="flex flex-col gap-1 border-t border-rule pt-4">
                    <p className="font-serif text-2xl font-semibold leading-tight">{f.name}</p>
                    <p className="text-sm text-ink-muted">{f.designation}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Section>
        </Reveal>
      ) : null}

      {/* The one statement band: the method in a sentence, and the way in. */}
      <section
        aria-labelledby="statement-title"
        className="bg-claret text-ink-inverse [--color-focus:var(--color-accent)]"
      >
        <Reveal direction="up" amount={0.3}>
          <div className="mx-auto flex max-w-page flex-col gap-10 px-4 py-24 md:px-8 md:py-32 lg:flex-row lg:items-end lg:justify-between lg:gap-20">
            <h2
              id="statement-title"
              className="max-w-4xl font-serif text-[2.4rem] font-medium leading-[1.05] text-ink-inverse md:text-[3.5rem] lg:text-[4.25rem]"
            >
              Every lecture begins with code you can run,{' '}
              <em className="text-accent">and ends with a test you pass to go on.</em>
            </h2>
            <div className="flex shrink-0 flex-col gap-4">
              <Button asChild size="lg" variant="accent" className="px-7">
                <Link href={curriculumHref}>See the curriculum</Link>
              </Button>
              <Link
                href="/pricing"
                className="text-sm text-ink-inverse/80 underline decoration-ink-inverse/40 underline-offset-4 hover:text-ink-inverse"
              >
                What enrolment includes
              </Link>
            </div>
          </div>
        </Reveal>
      </section>

      {teaserFaqs.length ? (
        <Section
          id="questions"
          number={7}
          label="Questions"
          title="Common questions"
          side
          action={<SectionLink href="/faq">All questions</SectionLink>}
        >
          <Accordion type="single" collapsible className="border-t border-ink/80">
            {teaserFaqs.map((faq) => (
              <AccordionItem key={faq.id} value={faq.id}>
                <AccordionTrigger className="font-serif text-xl font-semibold md:text-2xl">
                  {faq.question}
                </AccordionTrigger>
                <AccordionContent>
                  <Markdown source={faq.answer} className="text-ink-muted" />
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </Section>
      ) : null}

      <Section
        id="ask"
        number={8}
        label="Ask a question"
        title="Ask us about the course"
        intro="We reply by email, normally within two working days."
        side
      >
        <div className="rounded-sm border border-rule bg-surface p-5 md:p-8">
          <LazyEnquiryForm />
        </div>
      </Section>
    </>
  );
}

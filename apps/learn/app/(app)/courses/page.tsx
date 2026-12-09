import { Badge, Button, EmptyState, PageHeader } from '@codeforge/ui';
import { formatInr } from '@codeforge/validation';
import { BookOpen, CalendarClock } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { longDate, type AccessState } from '@/lib/billing';
import { serverJson } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Courses' };

interface CourseRow {
  slug: string;
  title: string;
  subtitle: string | null;
  pricePaise: number;
  validityDays: number;
  access: AccessState;
}

/** Every published course: open the ones you have, subscribe to the others. */
export default async function CoursesPage() {
  const data = await serverJson<{ courses: CourseRow[] }>('/learn/courses');
  const courses = data?.courses ?? [];

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Courses"
        description="Your subscribed courses open straight away. Others show their outline before you subscribe."
      />
      {courses.length === 0 ? (
        <EmptyState
          title="No courses are open yet"
          description="New courses are announced by email."
        />
      ) : (
        <ul className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {courses.map((c) => (
            <li
              key={c.slug}
              className="flex flex-col overflow-hidden rounded-md border border-rule bg-surface"
            >
              <div className="flex flex-1 flex-col gap-3 p-5">
                <div className="flex items-start justify-between gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-sm bg-primary text-ink-inverse">
                    <BookOpen size={20} strokeWidth={1.5} aria-hidden />
                  </span>
                  {c.access.active ? <Badge tone="success">Subscribed</Badge> : null}
                </div>
                <h2 className="text-xl">
                  <Link href={`/courses/${c.slug}`} className="hover:text-primary">
                    {c.title}
                  </Link>
                </h2>
                {c.subtitle ? <p className="text-sm text-ink-muted">{c.subtitle}</p> : null}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule bg-canvas/60 px-5 py-3">
                <span className="flex items-center gap-2 text-sm text-ink-muted">
                  <CalendarClock
                    size={16}
                    strokeWidth={1.5}
                    aria-hidden
                    className="text-ink-subtle"
                  />
                  {c.access.active ? (
                    <>Access until {longDate(c.access.validUntil!)}</>
                  ) : (
                    <>
                      <span className="figures text-ink">{formatInr(c.pricePaise)}</span> ·{' '}
                      {c.validityDays} days
                    </>
                  )}
                </span>
                <Button asChild size="sm" variant={c.access.active ? 'primary' : 'secondary'}>
                  <Link
                    href={c.access.active ? `/courses/${c.slug}` : `/checkout?course=${c.slug}`}
                  >
                    {c.access.active ? 'Open course' : 'Subscribe'}
                  </Link>
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

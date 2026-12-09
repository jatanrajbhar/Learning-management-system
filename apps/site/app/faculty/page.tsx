import { EmptyState } from '@codeforge/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { FacultyPhoto } from '@/components/faculty-photo';
import { PageHeader } from '@/components/page-header';
import { getFaculty } from '@/lib/api';

// Must be a literal for Next.js; keep in step with REVALIDATE_SECONDS in lib/api.ts.
export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Faculty',
  description: 'The engineers who teach the Webwright Academy courses on full-stack web development.',
  alternates: { canonical: '/faculty' },
};

export default async function FacultyPage() {
  const faculty = await getFaculty();
  return (
    <>
      <PageHeader eyebrow="Faculty" title="Taught by working engineers">
        The courses are taught by engineers who build, ship and maintain production web applications
        for a living.
      </PageHeader>
      <div className="mx-auto max-w-page px-4 py-10 md:px-8 md:py-14">
        {faculty.length === 0 ? (
          <EmptyState title="Faculty profiles are being added" />
        ) : (
          <ul className="flex flex-col gap-6">
            {faculty.map((f) => (
              <li
                key={f.slug}
                id={f.slug}
                className="grid scroll-mt-8 gap-6 rounded-md border border-rule bg-surface p-5 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-10 md:p-8"
              >
                <FacultyPhoto name={f.name} photoUrl={f.photoUrl} className="max-w-48" />
                <div className="flex flex-col gap-3">
                  <h2 className="text-2xl">{f.name}</h2>
                  <p className="text-ink-muted">{f.designation}</p>
                  <p className="prose-reading">{f.bio}</p>
                  {f.courses.length ? (
                    <p className="text-sm text-ink-subtle">
                      Teaches:{' '}
                      {f.courses.map((c, i) => (
                        <span key={c.slug}>
                          {i > 0 ? ', ' : null}
                          <Link
                            href={`/courses/${c.slug}`}
                            className="text-primary underline underline-offset-4"
                          >
                            {c.title}
                          </Link>
                        </span>
                      ))}
                    </p>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

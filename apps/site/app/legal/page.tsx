import { Badge } from '@codeforge/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/page-header';
import { getLegalList } from '@/lib/api';
import { dateIst } from '@/lib/site';

// Must be a literal for Next.js; keep in step with REVALIDATE_SECONDS in lib/api.ts.
export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Legal',
  description:
    'Terms of Use, Privacy Policy, refunds, cookies, grievance redressal and other policies.',
  alternates: { canonical: '/legal' },
};

export default async function LegalIndexPage() {
  const documents = await getLegalList();
  return (
    <>
      <PageHeader eyebrow="Legal" title="Policies and terms">
        The terms on which we provide the courses, and how we handle your personal data.
      </PageHeader>
      <div className="mx-auto max-w-page px-4 py-10 md:px-8 md:py-14">
        <ul className="grid gap-4 md:grid-cols-2">
          {documents.map((d) => (
            <li
              key={d.slug}
              className="relative flex flex-col justify-between gap-4 rounded-md border border-rule bg-surface p-5 hover:border-rule-strong"
            >
              <div className="flex flex-col gap-1">
                <Link
                  href={`/legal/${d.slug}`}
                  className="font-serif text-lg font-semibold after:absolute after:inset-0 hover:text-primary"
                >
                  {d.title}
                </Link>
                {d.summary ? <p className="text-sm text-ink-muted">{d.summary}</p> : null}
              </div>
              <div className="flex items-center gap-3 text-sm text-ink-subtle">
                {d.isDraft ? <Badge tone="warning">Draft</Badge> : null}
                <span>Updated {dateIst.format(new Date(d.updatedAt))}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

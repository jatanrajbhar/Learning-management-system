import { Alert, Markdown, markdownHeadings } from '@codeforge/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getLegal, getLegalList } from '@/lib/api';
import { dateIst } from '@/lib/site';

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
  const doc = await getLegal((await params).slug);
  if (!doc) return { title: 'Not found' };
  return {
    title: doc.title,
    description: doc.summary ?? undefined,
    alternates: { canonical: `/legal/${doc.slug}` },
  };
}

export default async function LegalDocumentPage({ params }: { params: Params }) {
  const { slug } = await params;
  const [doc, all] = await Promise.all([getLegal(slug), getLegalList()]);
  if (!doc) notFound();
  const headings = markdownHeadings(doc.body);

  return (
    <div className="mx-auto grid max-w-page gap-12 px-4 pb-8 pt-12 md:px-8 md:pt-20 lg:grid-cols-[minmax(0,1fr)_16rem] lg:gap-20">
      <article className="flex min-w-0 flex-col gap-8">
        <header className="flex flex-col gap-4">
          <p className="eyebrow">
            <Link href="/legal" className="hover:text-ink">
              Legal
            </Link>
          </p>
          <h1 className="text-3xl md:text-4xl">{doc.title}</h1>
          <p className="figures text-sm text-ink-subtle">
            Version {doc.version} · Last updated {dateIst.format(new Date(doc.updatedAt))}
            {doc.effectiveFrom
              ? ` · Effective from ${dateIst.format(new Date(doc.effectiveFrom))}`
              : ''}
          </p>
          {doc.isDraft ? (
            <Alert
              tone="warning"
              title="DRAFT — to be reviewed by legal counsel before publishing"
              className="max-w-reading"
            >
              This text is a working draft. It has not yet been reviewed by a lawyer and may change.
            </Alert>
          ) : null}
        </header>

        {headings.length > 3 ? (
          <nav aria-label="On this page" className="max-w-reading border-y border-rule py-4">
            <p className="eyebrow mb-2">On this page</p>
            <ol className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              {headings.map((h) => (
                <li key={h.id}>
                  <a href={`#${h.id}`} className="text-ink-muted hover:text-ink">
                    {h.text}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        ) : null}

        <Markdown source={doc.body} />
      </article>

      <aside className="flex flex-col gap-3 border-t border-rule pt-8 text-sm lg:sticky lg:top-8 lg:self-start lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
        <p className="eyebrow">Other policies</p>
        <ul className="flex flex-col gap-2">
          {all
            .filter((d) => d.slug !== doc.slug)
            .map((d) => (
              <li key={d.slug}>
                <Link href={`/legal/${d.slug}`} className="text-ink-muted hover:text-ink">
                  {d.title}
                </Link>
              </li>
            ))}
        </ul>
      </aside>
    </div>
  );
}

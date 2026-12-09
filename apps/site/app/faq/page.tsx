import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  EmptyState,
  Markdown,
  parseMarkdown,
} from '@codeforge/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/page-header';
import { getFaqs } from '@/lib/api';
import { JsonLd } from '@/lib/json-ld';

// Must be a literal for Next.js; keep in step with REVALIDATE_SECONDS in lib/api.ts.
export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Questions',
  description: 'Answers about the course format, tests, certificates, access, payments and GST.',
  alternates: { canonical: '/faq' },
};

/** Plain text of a Markdown answer, for structured data. */
function plain(markdown: string): string {
  return parseMarkdown(markdown)
    .map((b) => ('text' in b ? b.text : b.items.join(' ')))
    .join(' ')
    .replace(/\*\*/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
}

export default async function FaqPage() {
  const categories = await getFaqs();
  const all = categories.flatMap((c) => c.faqs);

  return (
    <>
      {all.length ? (
        <JsonLd
          data={{
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: all.map((f) => ({
              '@type': 'Question',
              name: f.question,
              acceptedAnswer: { '@type': 'Answer', text: plain(f.answer) },
            })),
          }}
        />
      ) : null}

      <PageHeader eyebrow="Questions" title="Questions and answers">
        If your question is not answered here,{' '}
        <Link href="/contact" className="text-primary underline underline-offset-4">
          ask us
        </Link>
        .
      </PageHeader>

      <div className="mx-auto grid max-w-page gap-10 px-4 py-10 md:px-8 md:py-14 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-16">
        {categories.length === 0 ? (
          <EmptyState title="Answers are being added" className="lg:col-span-2" />
        ) : (
          <>
            <div className="flex flex-col gap-6 lg:sticky lg:top-8 lg:self-start">
              <nav aria-label="Topics">
                <p className="eyebrow mb-3">Topics</p>
                <ul className="flex flex-wrap gap-2 text-sm lg:flex-col lg:gap-0">
                  {categories.map((c, i) => (
                    <li key={c.slug}>
                      <a
                        href={`#${c.slug}`}
                        className="flex items-baseline gap-3 rounded-sm border border-rule px-3 py-1.5 text-ink-muted hover:bg-sunken hover:text-ink lg:border-0 lg:px-2 lg:py-2"
                      >
                        <span className="figures text-xs text-accent-ink">
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        <span className="flex-1">{c.name}</span>
                        <span className="figures hidden text-xs text-ink-subtle lg:inline">
                          {c.faqs.length}
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
              <div className="hidden flex-col gap-2 rounded-md border border-rule bg-surface p-4 text-sm lg:flex">
                <p className="font-semibold text-ink">Not answered here?</p>
                <p className="text-ink-muted">
                  We reply by email, normally within two working days.
                </p>
                <Link
                  href="/contact"
                  className="font-medium text-primary underline underline-offset-4"
                >
                  Ask a question
                </Link>
              </div>
            </div>
            <div className="flex min-w-0 flex-col gap-12">
              {categories.map((c, i) => (
                <section
                  key={c.slug}
                  id={c.slug}
                  aria-labelledby={`${c.slug}-title`}
                  className="scroll-mt-8"
                >
                  <p className="eyebrow mb-2 text-accent-ink">{String(i + 1).padStart(2, '0')}</p>
                  <h2 id={`${c.slug}-title`} className="mb-4 text-2xl">
                    {c.name}
                  </h2>
                  <Accordion type="multiple" className="max-w-3xl">
                    {c.faqs.map((f) => (
                      <AccordionItem key={f.id} value={f.id}>
                        <AccordionTrigger>{f.question}</AccordionTrigger>
                        <AccordionContent>
                          <Markdown source={f.answer} className="text-ink-muted" />
                        </AccordionContent>
                      </AccordionItem>
                    ))}
                  </Accordion>
                </section>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
}

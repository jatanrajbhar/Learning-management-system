import { EmptyState } from '@codeforge/ui';
import { Check, FileText, RotateCcw, Tag } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/page-header';
import { PriceBreakup } from '@/components/price-breakup';
import { getCourses, getOffers } from '@/lib/api';
import { dateIst, formatDuration, plural } from '@/lib/site';

// Must be a literal for Next.js; keep in step with REVALIDATE_SECONDS in lib/api.ts.
export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Pricing',
  description: 'Course fees including GST, with the full price breakup and coupon codes.',
  alternates: { canonical: '/pricing' },
};

export default async function PricingPage() {
  const [courses, offers] = await Promise.all([getCourses(), getOffers()]);
  const offer = offers[0];

  return (
    <>
      <PageHeader
        eyebrow="Pricing"
        title="One payment per course, GST included"
        aside={
          offer ? (
            <div className="flex flex-col gap-2 rounded-md border border-accent/50 bg-deep-raised p-5">
              <p className="text-xs uppercase tracking-caps text-accent">Current offer</p>
              <p className="text-ink-inverse">{offer.description ?? 'Current offer.'}</p>
              <p className="text-sm text-ink-inverse/75">
                Code <span className="figures font-medium text-ink-inverse">{offer.code}</span>
                {offer.validUntil ? (
                  <>, valid until {dateIst.format(new Date(offer.validUntil))}</>
                ) : null}
              </p>
            </div>
          ) : undefined
        }
      >
        Access for a fixed period from the date of payment. Prices include GST at 18%; the breakup
        below shows the taxable value and the tax, and updates when you apply a coupon.
      </PageHeader>

      <div className="mx-auto flex max-w-page flex-col gap-6 px-4 py-10 md:px-8 md:py-14">
        {courses.length === 0 ? (
          <EmptyState title="Prices are being updated" description="Please check back shortly." />
        ) : (
          courses.map((course) => (
            <section
              key={course.slug}
              aria-labelledby={`price-${course.slug}`}
              className="grid gap-8 rounded-md border border-rule bg-surface p-6 md:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] lg:gap-14"
            >
              <div className="flex flex-col gap-4">
                <h2 id={`price-${course.slug}`} className="text-2xl">
                  {course.title}
                </h2>
                <p className="text-ink-muted">{course.subtitle}</p>
                <h3 className="pt-2 font-sans text-xs font-medium uppercase tracking-caps text-ink-subtle">
                  Included
                </h3>
                <ul className="flex flex-col gap-3 text-sm">
                  {[
                    `${plural(course.stats.subChapters, 'recorded sub-chapter')} (${formatDuration(course.stats.recordedMinutes)}) in ${plural(course.stats.chapters, 'chapter')}, and every chapter added during your access period`,
                    `A ${course.stats.questionsPerTest}-question test after every video`,
                    'Scheduled live classes, with recordings added afterwards',
                    'Study notes in PDF where a sub-chapter has them, viewed in the browser',
                    'Certificate on completion, verifiable online',
                    `${course.validityDays} days of access from the date of payment`,
                  ].map((item) => (
                    <li key={item} className="flex gap-2.5">
                      <Check
                        size={16}
                        strokeWidth={1.75}
                        className="mt-0.5 shrink-0 text-success"
                        aria-hidden
                      />
                      {item}
                    </li>
                  ))}
                </ul>
                <p className="text-sm text-ink-subtle">
                  <Link
                    href={`/courses/${course.slug}`}
                    className="text-primary underline underline-offset-4"
                  >
                    See the full curriculum
                  </Link>
                </p>
              </div>
              <div className="rounded-md border border-rule bg-canvas p-5 md:p-6">
                <PriceBreakup
                  courseSlug={course.slug}
                  base={course.price}
                  suggestedCode={offer?.code}
                />
              </div>
            </section>
          ))
        )}

        <section
          aria-label="Invoices, coupons and refunds"
          className="grid gap-8 pt-8 text-sm text-ink-muted md:grid-cols-3"
        >
          <div className="flex flex-col gap-2">
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
              <FileText size={18} strokeWidth={1.5} className="text-primary" aria-hidden />
              GST invoice
            </h2>
            <p>
              Issued for every purchase. Enter your GSTIN at checkout for an invoice in your
              firm&rsquo;s name. CGST and SGST apply if you are in the same state as the academy;
              IGST otherwise.
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
              <Tag size={18} strokeWidth={1.5} className="text-primary" aria-hidden />
              Coupons
            </h2>
            <p>
              One coupon per order. A coupon reduces the taxable value, and GST is charged on the
              reduced amount.{' '}
              <Link
                href="/legal/coupon-terms"
                className="text-primary underline underline-offset-4"
              >
                Coupon and Offer Terms
              </Link>
              .
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <h2 className="flex items-center gap-2 text-base font-semibold text-ink">
              <RotateCcw size={18} strokeWidth={1.5} className="text-primary" aria-hidden />
              Refunds
            </h2>
            <p>
              Cancel within 7 days of payment for a full refund if you have watched no more than 10%
              of the course.{' '}
              <Link href="/legal/refund" className="text-primary underline underline-offset-4">
                Refund and Cancellation Policy
              </Link>
              .
            </p>
          </div>
        </section>
      </div>
    </>
  );
}

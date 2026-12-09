import { Mail, MessageSquareWarning, Scale, UserRound } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { EnquiryForm } from '@/components/enquiry-form';
import { PageHeader } from '@/components/page-header';
import { getSiteInfo } from '@/lib/api';

// Must be a literal for Next.js; keep in step with REVALIDATE_SECONDS in lib/api.ts.
export const revalidate = 300;

export const metadata: Metadata = {
  title: 'Contact',
  description: 'Ask a question about the courses, fees, GST invoices or access.',
  alternates: { canonical: '/contact' },
};

const isReal = (value?: string) => Boolean(value && !/\[|\(placeholder\)/i.test(value));

export default async function ContactPage() {
  const info = await getSiteInfo();
  const officer = info?.grievanceOfficer;

  return (
    <>
      <PageHeader eyebrow="Contact" title="Ask a question">
        Questions about the course, fees, GST invoices or access. We reply by email, normally within
        two working days.
      </PageHeader>
      <div className="mx-auto grid max-w-page gap-10 px-4 py-10 md:px-8 md:py-14 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-14">
        <div className="min-w-0 self-start rounded-md border border-rule bg-surface p-5 md:p-8">
          <h2 className="mb-6 text-xl">Your question</h2>
          <EnquiryForm />
        </div>
        <aside
          aria-label="Other ways to reach us"
          className="flex flex-col divide-y divide-rule self-start text-sm"
        >
          <div className="flex gap-4 py-5 first:pt-0">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-sm bg-primary-tint text-primary">
              <Mail size={18} strokeWidth={1.5} aria-hidden />
            </span>
            <div className="flex min-w-0 flex-col gap-1.5">
              <h2 className="text-base font-semibold">Email</h2>
              <a
                className="break-all text-primary underline underline-offset-4"
                href={`mailto:${info?.supportEmail ?? 'support@webwrightacademy.com'}`}
              >
                {info?.supportEmail ?? 'support@webwrightacademy.com'}
              </a>
            </div>
          </div>
          <div className="flex gap-4 py-5 first:pt-0">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-sm bg-primary-tint text-primary">
              <UserRound size={18} strokeWidth={1.5} aria-hidden />
            </span>
            <div className="flex min-w-0 flex-col gap-1.5">
              <h2 className="text-base font-semibold">Students</h2>
              <p className="text-ink-muted">
                For a problem with your account or a payment, write from your registered email
                address and include your order reference.
              </p>
            </div>
          </div>
          <div className="flex gap-4 py-5 first:pt-0">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-sm bg-primary-tint text-primary">
              <MessageSquareWarning size={18} strokeWidth={1.5} aria-hidden />
            </span>
            <div className="flex min-w-0 flex-col gap-1.5">
              <h2 className="text-base font-semibold">Complaints</h2>
              <p className="text-ink-muted">
                {isReal(officer?.name) ? `${officer!.name}, ` : ''}Grievance Officer
                {officer?.email ? (
                  <>
                    {' — '}
                    <a
                      className="text-primary underline underline-offset-4"
                      href={`mailto:${officer.email}`}
                    >
                      {officer.email}
                    </a>
                  </>
                ) : null}
                . Acknowledged within 48 hours. See{' '}
                <Link href="/legal/grievance" className="text-primary underline underline-offset-4">
                  Grievance Redressal
                </Link>
                .
              </p>
            </div>
          </div>
          <div className="flex gap-4 py-5 first:pt-0">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-sm bg-primary-tint text-primary">
              <Scale size={18} strokeWidth={1.5} aria-hidden />
            </span>
            <div className="flex min-w-0 flex-col gap-1.5">
              <h2 className="text-base font-semibold">Not legal advice</h2>
              <p className="text-ink-muted">
                We can explain what the course covers, but cannot advise on a particular case or
                transaction.
              </p>
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}

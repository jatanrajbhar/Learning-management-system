import { Badge, Button, EmptyState, PageHeader, Panel } from '@codeforge/ui';
import { Award, BadgeCheck, Download, ExternalLink } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { longDate } from '@/lib/billing';
import { serverJson } from '@/lib/server-api';
import { ConfirmNameForm } from './confirm-name-form';

export const metadata: Metadata = { title: 'Certificates' };

interface Certificates {
  fullName: string;
  nameConfirmed: boolean;
  pending: { courseId: string; title: string }[];
  certificates: {
    id: string;
    number: string;
    course: { title: string; slug: string };
    name: string;
    completedAt: string;
    issuedAt: string;
    revoked: boolean;
    verifyUrl: string;
  }[];
}

/** Certificates of completion (SPEC §2.10). */
export default async function CertificatesPage() {
  const data = await serverJson<Certificates>('/learn/certificates');
  if (!data) return null;
  const valid = data.certificates.filter((c) => !c.revoked);
  const revoked = data.certificates.filter((c) => c.revoked);

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Certificates"
        title="Certificates of completion"
        description="Issued when every required sub-chapter of a course is complete: the lecture watched and its test passed. Each one carries a number and a QR code that anyone can check on the Webwright Academy website."
      />

      {data.pending.length && !data.nameConfirmed ? (
        <section
          aria-labelledby="confirm-name"
          className="flex max-w-3xl flex-col gap-4 rounded-md border border-accent/60 bg-accent-tint p-5 md:p-6"
        >
          <h2 id="confirm-name" className="flex items-center gap-2 text-lg">
            <BadgeCheck size={20} strokeWidth={1.5} className="text-accent-ink" aria-hidden />
            Confirm the name on your certificate
          </h2>
          <p className="text-sm text-ink-muted">
            You have completed{' '}
            {data.pending.map((p, i) => (
              <span key={p.courseId}>
                {i ? ', ' : ''}
                <span className="font-medium text-ink">{p.title}</span>
              </span>
            ))}
            . Check the spelling of your name exactly as it should be printed. Once confirmed it
            cannot be changed from your account; corrections after that go through our support team
            and need a reissued certificate.
          </p>
          <ConfirmNameForm fullName={data.fullName} />
        </section>
      ) : null}

      <section aria-labelledby="your-certificates" className="flex flex-col gap-4">
        <h2 id="your-certificates" className="font-sans text-sm font-semibold">
          Your certificates
        </h2>
        {valid.length ? (
          <ul className="grid gap-4 lg:grid-cols-2">
            {valid.map((c) => (
              <li
                key={c.id}
                className="flex flex-col overflow-hidden rounded-md border border-rule bg-surface"
              >
                <div className="flex flex-col gap-4 border-b border-rule p-5 md:p-6">
                  <div className="flex items-start justify-between gap-4">
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-deep text-accent">
                      <Award size={22} strokeWidth={1.5} aria-hidden />
                    </span>
                    <span className="figures text-sm text-ink-muted">{c.number}</span>
                  </div>
                  <div className="flex flex-col gap-1">
                    <p className="text-xs uppercase tracking-caps text-ink-subtle">
                      Certificate of completion
                    </p>
                    <p className="font-serif text-xl text-ink">{c.course.title}</p>
                  </div>
                  <dl className="grid grid-cols-2 gap-4 text-sm">
                    <div className="flex flex-col gap-0.5">
                      <dt className="text-xs text-ink-subtle">Awarded to</dt>
                      <dd>{c.name}</dd>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <dt className="text-xs text-ink-subtle">Completed on</dt>
                      <dd>{longDate(c.completedAt)}</dd>
                    </div>
                  </dl>
                </div>
                <div className="flex flex-wrap gap-2 bg-sunken/60 px-5 py-3 md:px-6">
                  <Button asChild size="sm">
                    <a href={`/api/learn/certificates/${c.id}/pdf`}>
                      <Download size={16} strokeWidth={1.5} aria-hidden />
                      Download PDF
                    </a>
                  </Button>
                  <Button asChild size="sm" variant="secondary">
                    <a href={c.verifyUrl} target="_blank" rel="noopener">
                      <ExternalLink size={16} strokeWidth={1.5} aria-hidden />
                      Verification page
                    </a>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            title="No certificates yet"
            description={
              data.pending.length
                ? 'Confirm your name above and your certificate will be issued at once.'
                : 'Complete every required sub-chapter of a course to receive its certificate.'
            }
            action={
              <Button asChild variant="secondary">
                <Link href="/dashboard">Back to the dashboard</Link>
              </Button>
            }
          />
        )}
      </section>

      {revoked.length ? (
        <Panel title="Withdrawn certificates" tone="sunken" className="max-w-2xl">
          <ul className="flex flex-col divide-y divide-rule">
            {revoked.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-baseline justify-between gap-3 py-2.5 text-sm first:pt-0"
              >
                <span>
                  {c.course.title} <span className="figures text-ink-subtle">{c.number}</span>
                </span>
                <Badge tone="neutral">Revoked</Badge>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-ink-subtle">
            A revoked certificate shows as revoked on the verification page. If it was replaced, the
            new certificate is listed above.
          </p>
        </Panel>
      ) : null}
    </div>
  );
}

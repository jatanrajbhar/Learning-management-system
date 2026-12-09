import { Alert, Table, TableBody, TableCell, TableHead, TableRow } from '@codeforge/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { PageHeader } from '@/components/page-header';
import { publicApiForVisitor } from '@/lib/api';
import { dateIst } from '@/lib/site';
import { VerifyForm } from '../verify-form';

// A verification result names a person: never cache it and keep it out of search engines.
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Certificate verification',
  robots: { index: false, follow: false },
};

type Result =
  | {
      status: 'valid';
      certificateNumber: string;
      holderName: string;
      courseTitle: string;
      completedAt: string;
      issuedAt: string;
    }
  | { status: 'revoked'; certificateNumber: string; revokedAt: string };

export default async function VerifyResultPage({ params }: { params: Promise<{ id: string }> }) {
  const id = decodeURIComponent((await params).id).slice(0, 64);
  const res = await publicApiForVisitor(`/certificates/${encodeURIComponent(id)}`);
  const body = res
    ? ((await res.json().catch(() => null)) as (Result & { message?: string }) | null)
    : null;

  let outcome;
  if (res?.ok && body?.status === 'valid') {
    outcome = (
      <div className="flex max-w-xl flex-col gap-6">
        <Alert tone="success" title="This certificate is valid">
          It was issued by Webwright Academy to the person named below.
        </Alert>
        <Table label="Certificate details">
          <TableBody>
            {[
              [
                'Certificate number',
                <span key="n" className="figures">
                  {body.certificateNumber}
                </span>,
              ],
              ['Awarded to', body.holderName],
              ['Course', body.courseTitle],
              ['Completed on', dateIst.format(new Date(body.completedAt))],
            ].map(([term, value]) => (
              <TableRow key={String(term)}>
                <TableHead scope="row" className="w-48">
                  {term}
                </TableHead>
                <TableCell>{value}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="text-sm text-ink-subtle">
          A certificate records completion of a course. It is not an accredited qualification. See the{' '}
          <Link
            href="/legal/certificate-policy"
            className="text-primary underline underline-offset-4"
          >
            Certificate Policy
          </Link>
          .
        </p>
      </div>
    );
  } else if (res?.ok && body?.status === 'revoked') {
    outcome = (
      <Alert tone="error" title="This certificate has been revoked" className="max-w-xl">
        Certificate <span className="figures">{body.certificateNumber}</span> was revoked on{' '}
        {dateIst.format(new Date(body.revokedAt))} and is no longer valid.
      </Alert>
    );
  } else if (res?.status === 404 || res?.status === 400) {
    outcome = (
      <Alert tone="error" title="No certificate found" className="max-w-xl">
        {body?.message ?? 'No certificate matches that number.'} If you believe this is wrong, write
        to support@webwrightacademy.com.
      </Alert>
    );
  } else if (res?.status === 429) {
    outcome = (
      <Alert tone="warning" title="Too many checks" className="max-w-xl">
        Please wait a few minutes and try again.
      </Alert>
    );
  } else {
    outcome = (
      <Alert
        tone="warning"
        title="We could not check this certificate just now"
        className="max-w-xl"
      >
        Please try again in a few minutes.
      </Alert>
    );
  }

  return (
    <>
      <PageHeader eyebrow="Certificates" title="Certificate verification" />
      <div className="mx-auto flex max-w-page flex-col gap-10 px-4 py-10 md:px-8 md:py-14">
        {outcome}
        <div className="flex max-w-xl flex-col gap-4 rounded-md border border-rule bg-surface p-5 md:p-8">
          <h2 className="text-xl">Check another certificate</h2>
          <VerifyForm />
        </div>
      </div>
    </>
  );
}

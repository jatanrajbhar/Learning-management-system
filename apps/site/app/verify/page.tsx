import { BadgeCheck, CalendarCheck, QrCode, UserRound } from 'lucide-react';
import type { Metadata } from 'next';
import { PageHeader } from '@/components/page-header';
import { VerifyForm } from './verify-form';

export const metadata: Metadata = {
  title: 'Verify a certificate',
  description:
    'Check that a Webwright Academy certificate is genuine using its certificate number or QR code.',
  alternates: { canonical: '/verify' },
};

export default function VerifyPage() {
  return (
    <>
      <PageHeader eyebrow="Certificates" title="Verify a certificate">
        Enter the number printed on the certificate, or scan its QR code. You will see the
        holder&rsquo;s name, the course and the completion date.
      </PageHeader>
      <div className="mx-auto grid max-w-page gap-10 px-4 py-10 md:px-8 md:py-14 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-14">
        <div className="min-w-0 self-start rounded-md border border-rule bg-surface p-5 md:p-8">
          <VerifyForm />
        </div>
        <aside aria-labelledby="verify-shows" className="flex flex-col gap-4 self-start text-sm">
          <h2 id="verify-shows" className="text-base font-semibold">
            What the check shows
          </h2>
          <ul className="flex flex-col divide-y divide-rule border-y border-rule">
            {[
              { icon: BadgeCheck, text: 'Whether the certificate is valid or has been revoked' },
              { icon: UserRound, text: 'The name of the holder, as printed' },
              { icon: CalendarCheck, text: 'The course and the date it was completed' },
              { icon: QrCode, text: 'The QR code on the certificate opens this same check' },
            ].map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-3 py-3 text-ink-muted">
                <Icon
                  size={18}
                  strokeWidth={1.5}
                  className="mt-0.5 shrink-0 text-primary"
                  aria-hidden
                />
                {text}
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </>
  );
}

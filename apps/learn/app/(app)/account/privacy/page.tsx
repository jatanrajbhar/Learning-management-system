import { Panel } from '@codeforge/ui';
import type { Metadata } from 'next';
import { siteLinks } from '@/lib/links';
import { serverJson } from '@/lib/server-api';
import { DataRequests, type DataRequestRow } from './data-requests';

export const metadata: Metadata = { title: 'Your data' };

/** DPDP rights (SPEC §4): a copy of your data, or deleting your account. */
export default async function PrivacyPage() {
  const data = await serverJson<{ requests: DataRequestRow[] }>('/me/data-requests');

  return (
    <div className="flex flex-col gap-8">
      <div className="flex max-w-reading flex-col gap-3">
        <p className="eyebrow">Account</p>
        <h1 className="text-2xl md:text-3xl">Your data</h1>
        <p className="text-ink-muted">
          Under the Digital Personal Data Protection Act, 2023 you may ask for a copy of the
          personal data we hold about you, and ask us to delete your account. Each request is
          handled by our team, usually within 7 working days. Our{' '}
          <a href={siteLinks.privacy} className="text-primary hover:underline">
            Privacy Policy
          </a>{' '}
          explains what we collect and why.
        </p>
      </div>
      <DataRequests initial={data?.requests ?? []} />
      <Panel title="Questions or complaints" className="max-w-reading">
        <div className="flex flex-col gap-3">
          <p className="text-sm text-ink-muted">
            Write to our Grievance Officer; the contact details are on the{' '}
            <a href={siteLinks.grievance} className="text-primary hover:underline">
              Grievance Redressal
            </a>{' '}
            page.
          </p>
        </div>
      </Panel>
    </div>
  );
}

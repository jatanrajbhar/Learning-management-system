import { Alert, Badge, PageHeader, Panel } from '@codeforge/ui';
import type { ProfileUpdateInput } from '@codeforge/validation';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentStudent } from '@/lib/server-api';
import { ProfileForm } from './profile-form';

export const metadata: Metadata = { title: 'Your profile' };

/** LEARN "Your profile": the details the academy holds about the student, and how to change them. */
export default async function ProfilePage() {
  const current = await getCurrentStudent();
  if (!current) redirect('/login?expired=1');
  const { user } = current;

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow="Account"
        title="Your profile"
        description="Your details appear on invoices and, for your name, on your certificate."
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,32rem)_minmax(0,1fr)] lg:items-start">
        <Panel title="Personal details">
          <ProfileForm
            initial={{
              fullName: user.fullName,
              mobile: user.mobile.replace(/^\+91/, ''),
              // The API validates these on the way in and stores them from the same lists.
              stateCode: user.stateCode as ProfileUpdateInput['stateCode'],
              profession: user.profession as ProfileUpdateInput['profession'],
            }}
            nameLocked={user.nameLocked}
          />
        </Panel>
        <div className="flex flex-col gap-6">
          <Panel title="Sign-in">
            <dl className="flex flex-col gap-4 text-sm">
              <div className="flex flex-col gap-1">
                <dt className="text-ink-subtle">Email address</dt>
                <dd className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{user.email}</span>
                  <Badge tone={user.emailVerified ? 'success' : 'warning'}>
                    {user.emailVerified ? 'Confirmed' : 'Not confirmed'}
                  </Badge>
                </dd>
              </div>
              <p className="text-ink-muted">
                Your email address is how you sign in, so it cannot be changed here. To use a
                different one, write to us from the Contact page on the public site.
              </p>
            </dl>
          </Panel>
          <Panel title="Name on your certificate">
            {user.nameLocked ? (
              <Alert tone="info">
                Your name was confirmed for your certificate, so it is locked. If it has a spelling
                mistake, write to us and we will correct it.
              </Alert>
            ) : (
              <p className="text-sm text-ink-muted">
                Check that your full name is spelled the way you want it printed. You confirm it
                once more when your first certificate is ready, and it is locked from then on.
              </p>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}

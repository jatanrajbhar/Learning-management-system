import { Panel } from '@codeforge/ui';
import Link from 'next/link';
import type { Metadata } from 'next';
import { serverApi } from '@/lib/server-api';
import { ChangePasswordForm } from './change-password-form';
import { SessionList, type SessionRow } from './session-list';

export const metadata: Metadata = { title: 'Account security' };

export default async function SecurityPage() {
  const res = await serverApi('/auth/sessions');
  const { sessions } = res.ok
    ? ((await res.json()) as { sessions: SessionRow[] })
    : { sessions: [] };

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <p className="eyebrow">Account</p>
        <h1 className="text-2xl md:text-3xl">Account security</h1>
      </div>

      <Panel title="Where you are signed in">
        <div className="flex flex-col gap-4">
          <SessionList initial={sessions} />
        </div>
      </Panel>

      <Panel title="Change password" className="max-w-xl">
        <div className="flex flex-col gap-4">
          <p className="text-sm text-ink-muted">
            Changing your password signs you out on every other device.
          </p>
          <ChangePasswordForm />
        </div>
      </Panel>

      <p className="text-sm text-ink-muted">
        To download a copy of your data or delete your account, see{' '}
        <Link href="/account/privacy" className="text-primary hover:underline">
          Your data
        </Link>
        .
      </p>
    </div>
  );
}

import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { LoginShell } from '@/components/login-shell';
import { getCurrentAdmin, stepPath } from '@/lib/server-api';
import { VerifyForm } from './verify-form';

export const metadata: Metadata = { title: 'Two-factor authentication' };

export default async function VerifyPage() {
  const current = await getCurrentAdmin();
  if (!current) redirect('/login?expired=1');
  if (current.mfa !== 'totp') redirect(stepPath(current.mfa));

  return (
    <LoginShell
      step="Step 2 of 2"
      title="Enter your authentication code"
      intro={
        <>
          Open your authenticator app and enter the 6-digit code for{' '}
          <span className="font-medium text-ink">{current.admin.email}</span>.
        </>
      }
    >
      <VerifyForm />
    </LoginShell>
  );
}

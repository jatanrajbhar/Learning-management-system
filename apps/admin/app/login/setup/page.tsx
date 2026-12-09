import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { LoginShell } from '@/components/login-shell';
import { getCurrentAdmin, stepPath } from '@/lib/server-api';
import { SetupTotp } from './setup-totp';

export const metadata: Metadata = { title: 'Set up two-factor authentication' };

export default async function SetupPage() {
  const current = await getCurrentAdmin();
  if (!current) redirect('/login?expired=1');
  if (current.mfa !== 'enrol') redirect(stepPath(current.mfa));

  return (
    <LoginShell
      step="Step 2 of 2 · First sign-in"
      title={'Set up two‑factor authentication'}
      intro="Staff accounts need a code from an authenticator app (for example Google Authenticator, Microsoft Authenticator or 1Password) every time they sign in."
    >
      <SetupTotp />
    </LoginShell>
  );
}

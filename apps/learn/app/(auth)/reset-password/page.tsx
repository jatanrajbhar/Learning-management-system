import type { Metadata } from 'next';
import { AuthShell } from '@/components/auth-shell';
import { ResetPasswordForm } from './reset-password-form';

export const metadata: Metadata = { title: 'Choose a new password', referrer: 'no-referrer' };

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function ResetPasswordPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const token = typeof params.token === 'string' ? params.token : '';
  return (
    <AuthShell
      eyebrow="Student platform"
      title="Choose a new password"
      intro="Once saved, you will be signed out on every device and can sign in with the new password."
    >
      <ResetPasswordForm token={token} />
    </AuthShell>
  );
}

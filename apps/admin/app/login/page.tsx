import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { LoginShell } from '@/components/login-shell';
import { getCurrentAdmin, stepPath } from '@/lib/server-api';
import { AdminLoginForm } from './login-form';

export const metadata: Metadata = { title: 'Sign in' };

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function AdminLoginPage({ searchParams }: { searchParams: Search }) {
  const current = await getCurrentAdmin();
  if (current) redirect(stepPath(current.mfa));
  const params = await searchParams;
  const notice =
    params.expired === '1'
      ? 'Your session ended. Please sign in again.'
      : params['signed-out'] === '1'
        ? 'You have signed out.'
        : null;

  return (
    <LoginShell
      step="Admin panel"
      title="Staff sign in"
      intro="For academy staff only. Every sign-in is recorded."
    >
      <AdminLoginForm notice={notice} />
    </LoginShell>
  );
}

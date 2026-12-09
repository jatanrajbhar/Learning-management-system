import type { Metadata } from 'next';
import { AuthShell } from '@/components/auth-shell';
import { VerifyEmail } from './verify-email';

export const metadata: Metadata = { title: 'Confirm your email', referrer: 'no-referrer' };

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function VerifyEmailPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const token = typeof params.token === 'string' ? params.token : '';
  return (
    <AuthShell eyebrow="Student platform" title="Confirm your email">
      <VerifyEmail token={token} />
    </AuthShell>
  );
}

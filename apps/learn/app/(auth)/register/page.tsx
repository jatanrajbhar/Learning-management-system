import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AsideNotes, AuthShell } from '@/components/auth-shell';
import { safeNext } from '@/lib/links';
import { getCurrentStudent } from '@/lib/server-api';
import { RegisterForm } from './register-form';

export const metadata: Metadata = { title: 'Create an account' };

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function RegisterPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const next = safeNext(params.next);
  if (await getCurrentStudent()) redirect(next);
  const ref = typeof params.ref === 'string' ? params.ref.slice(0, 16) : '';

  return (
    <AuthShell
      title="Create your account"
      tabs={{ active: 'register', next }}
      intro="Registration is free. Course videos, study PDFs and tests open once you subscribe to a course."
      aside={
        <AsideNotes
          title="Before you register"
          items={[
            {
              term: 'Your name',
              detail:
                'Enter it exactly as it should appear on your certificate. You will confirm the spelling once before your first certificate is issued.',
            },
            {
              term: 'State or union territory',
              detail: 'Used as the place of supply on your GST invoice (CGST and SGST, or IGST).',
            },
            {
              term: 'Email confirmation',
              detail:
                'We send a confirmation link. You need a confirmed email address before you can buy a course.',
            },
            {
              term: 'Referral code',
              detail:
                'If another student referred you, enter their 8-character code. It cannot be added later.',
            },
          ]}
        />
      }
    >
      <RegisterForm next={next} referralCode={ref} />
    </AuthShell>
  );
}

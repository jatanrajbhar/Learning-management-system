import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AsideNotes, AuthShell } from '@/components/auth-shell';
import { safeNext } from '@/lib/links';
import { getCurrentStudent } from '@/lib/server-api';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Sign in' };

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function LoginPage({ searchParams }: { searchParams: Search }) {
  const params = await searchParams;
  const next = safeNext(params.next);
  if (await getCurrentStudent()) redirect(next);

  const notice =
    params.reset === '1'
      ? 'Your password has been changed. Sign in with your new password.'
      : params.expired === '1'
        ? 'Your session ended. Please sign in again.'
        : params['signed-out'] === '1'
          ? 'You have signed out.'
          : null;

  return (
    <AuthShell
      title="Welcome back"
      intro="Sign in with the email address you registered with to continue your course."
      tabs={{ active: 'login', next }}
      aside={
        <AsideNotes
          title="About signing in"
          items={[
            {
              term: 'Keep me signed in',
              detail:
                'Keeps you signed in on this device for 30 days. Leave it unticked on a shared or office computer; you will then be signed out when the browser closes or after 12 hours without activity.',
            },
            {
              term: 'One device at a time',
              detail:
                'Your account can be open on one device at a time. Signing in on a new device signs out the previous one, and we email you when that happens.',
            },
            {
              term: 'Locked out?',
              detail:
                'After five incorrect passwords, sign-in pauses for 15 minutes. You can reset your password at any time.',
            },
          ]}
        />
      }
    >
      <LoginForm next={next} notice={notice} />
    </AuthShell>
  );
}

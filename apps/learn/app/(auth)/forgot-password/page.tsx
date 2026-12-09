import type { Metadata } from 'next';
import { AsideNotes, AuthShell } from '@/components/auth-shell';
import { ForgotPasswordForm } from './forgot-password-form';

export const metadata: Metadata = { title: 'Reset your password' };

export default function ForgotPasswordPage() {
  return (
    <AuthShell
      eyebrow="Student platform"
      title="Reset your password"
      intro="Enter the email address you registered with. We will send you a link to choose a new password."
      aside={
        <AsideNotes
          title="How the reset works"
          items={[
            {
              term: 'The link',
              detail:
                'Expires in 30 minutes and can be used once. A newer link replaces any earlier one.',
            },
            {
              term: 'After you reset',
              detail: 'You are signed out on every device, and we email you to confirm the change.',
            },
            {
              term: 'No email?',
              detail:
                'Check your spam folder, and that you used the address you registered with. You can ask for up to three links an hour.',
            },
          ]}
        />
      }
    >
      <ForgotPasswordForm />
    </AuthShell>
  );
}

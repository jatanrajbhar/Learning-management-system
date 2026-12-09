'use client';

import { Alert, Button, Field, PasswordInput } from '@codeforge/ui';
import { api, applyServerErrors } from '@codeforge/ui/api';
import { AUTH, resetPasswordFormSchema } from '@codeforge/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { TextLink } from '@/components/auth-shell';

type FormValues = z.input<typeof resetPasswordFormSchema>;
type LinkState = 'checking' | 'valid' | 'invalid';

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const [linkState, setLinkState] = useState<LinkState>(token ? 'checking' : 'invalid');
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(resetPasswordFormSchema),
    defaultValues: { password: '', confirmPassword: '' },
  });

  // Check the link before asking for a password, so an expired link is reported up front.
  useEffect(() => {
    if (!token) return;
    // Remove the token from the address bar and browser history.
    window.history.replaceState(null, '', '/reset-password');
    api<{ valid: boolean }>('/auth/reset-password/check', { body: { token } })
      .then((r) => setLinkState(r.valid ? 'valid' : 'invalid'))
      .catch(() => setLinkState('invalid'));
  }, [token]);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api('/auth/reset-password', { body: { token, password: values.password } });
      router.replace('/login?reset=1');
    } catch (error) {
      setFormError(applyServerErrors(error, setError, ['password']));
    }
  });

  if (linkState === 'checking') {
    return (
      <p className="text-ink-muted" role="status">
        Checking your link…
      </p>
    );
  }

  if (linkState === 'invalid') {
    return (
      <div className="flex flex-col gap-5">
        <Alert tone="error" title="This link cannot be used">
          It may have expired (links last {AUTH.RESET_TOKEN_MINUTES} minutes), already been used, or
          been replaced by a newer link.
        </Alert>
        <p className="text-sm text-ink-muted">
          <TextLink href="/forgot-password">Request a new link</TextLink>
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      {formError ? <Alert tone="error">{formError}</Alert> : null}
      <Field
        label="New password"
        hint={`At least ${AUTH.PASSWORD_MIN_LENGTH} characters.`}
        error={errors.password?.message}
        required
      >
        <PasswordInput autoComplete="new-password" autoFocus {...register('password')} />
      </Field>
      <Field label="Confirm new password" error={errors.confirmPassword?.message} required>
        <PasswordInput autoComplete="new-password" {...register('confirmPassword')} />
      </Field>
      <Button type="submit" size="lg" loading={isSubmitting} className="w-full">
        Save new password
      </Button>
    </form>
  );
}

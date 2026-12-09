'use client';

import { Alert, Button, Field, Input } from '@codeforge/ui';
import { api, applyServerErrors } from '@codeforge/ui/api';
import { forgotPasswordSchema, type ForgotPasswordInput } from '@codeforge/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useCallback, useState } from 'react';
import { useForm } from 'react-hook-form';
import { TextLink } from '@/components/auth-shell';
import { Turnstile } from '@/components/turnstile';

export function ForgotPasswordForm() {
  const [sentMessage, setSentMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '', turnstileToken: '' },
  });
  const onToken = useCallback((token: string) => setValue('turnstileToken', token), [setValue]);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const res = await api<{ message: string }>('/auth/forgot-password', { body: values });
      setSentMessage(res.message);
    } catch (error) {
      setFormError(applyServerErrors(error, setError, ['email', 'turnstileToken']));
      setTurnstileReset((n) => n + 1);
    }
  });

  if (sentMessage) {
    return (
      <div className="flex flex-col gap-5">
        <Alert tone="success" title="Check your email">
          {sentMessage}
        </Alert>
        <p className="text-sm text-ink-muted">
          <TextLink href="/login">Back to sign in</TextLink>
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      {formError ? <Alert tone="error">{formError}</Alert> : null}
      <Field label="Email" error={errors.email?.message}>
        <Input
          type="email"
          autoComplete="email"
          inputMode="email"
          autoFocus
          {...register('email')}
        />
      </Field>
      <Turnstile onToken={onToken} resetKey={turnstileReset} />
      {errors.turnstileToken?.message ? (
        <p className="text-sm text-error">{errors.turnstileToken.message}</p>
      ) : null}
      <Button type="submit" size="lg" loading={isSubmitting} className="w-full">
        Send reset link
      </Button>
      <p className="border-t border-rule pt-5 text-sm text-ink-muted">
        Remembered it? <TextLink href="/login">Sign in</TextLink>
      </p>
    </form>
  );
}

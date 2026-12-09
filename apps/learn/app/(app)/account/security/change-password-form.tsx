'use client';

import { Alert, Button, Field, PasswordInput } from '@codeforge/ui';
import { api, applyServerErrors } from '@codeforge/ui/api';
import { AUTH, changePasswordSchema } from '@codeforge/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';

type Values = z.input<typeof changePasswordSchema>;

export function ChangePasswordForm() {
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setMessage(null);
    try {
      await api('/auth/change-password', { body: values });
      reset();
      setMessage({
        tone: 'success',
        text: 'Password changed. Other devices have been signed out.',
      });
    } catch (error) {
      setMessage({
        tone: 'error',
        text: applyServerErrors(error, setError, ['currentPassword', 'newPassword']),
      });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      <Field label="Current password" error={errors.currentPassword?.message}>
        <PasswordInput autoComplete="current-password" {...register('currentPassword')} />
      </Field>
      <Field
        label="New password"
        hint={`At least ${AUTH.PASSWORD_MIN_LENGTH} characters.`}
        error={errors.newPassword?.message}
      >
        <PasswordInput autoComplete="new-password" {...register('newPassword')} />
      </Field>
      <Button type="submit" loading={isSubmitting} className="self-start">
        Change password
      </Button>
    </form>
  );
}

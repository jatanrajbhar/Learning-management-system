'use client';

import { Alert, Button, Field, Input, PasswordInput } from '@codeforge/ui';
import { api, applyServerErrors } from '@codeforge/ui/api';
import { adminLoginSchema, type AdminLoginNext } from '@codeforge/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';

type Values = z.input<typeof adminLoginSchema>;

export function AdminLoginForm({ notice }: { notice: string | null }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(adminLoginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const { next } = await api<{ next: AdminLoginNext }>('/admin/auth/login', { body: values });
      if (next === 'none') {
        router.replace('/');
        router.refresh();
      } else {
        router.replace(next === 'enrol' ? '/login/setup' : '/login/verify');
      }
    } catch (error) {
      setFormError(applyServerErrors(error, setError, ['email', 'password']));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      {notice ? <Alert tone="info">{notice}</Alert> : null}
      {formError ? <Alert tone="error">{formError}</Alert> : null}
      <Field label="Email" error={errors.email?.message}>
        <Input type="email" autoComplete="username" autoFocus {...register('email')} />
      </Field>
      <Field label="Password" error={errors.password?.message}>
        <PasswordInput autoComplete="current-password" {...register('password')} />
      </Field>
      <Button type="submit" loading={isSubmitting} className="w-full">
        Continue
      </Button>
      <p className="text-sm text-ink-subtle">
        Forgotten your password or lost your authenticator? Ask a Super Admin to reset your account.
      </p>
    </form>
  );
}

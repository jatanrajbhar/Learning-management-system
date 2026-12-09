'use client';

import { Alert, Button, Field, Input } from '@codeforge/ui';
import { api, ApiRequestError, applyServerErrors } from '@codeforge/ui/api';
import { recoveryCodeSchema, totpCodeSchema } from '@codeforge/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

const codeForm = z.object({ code: totpCodeSchema });
const recoveryForm = z.object({ recoveryCode: recoveryCodeSchema });

export function VerifyForm() {
  const [mode, setMode] = useState<'code' | 'recovery'>('code');
  return mode === 'code' ? (
    <CodeForm onUseRecovery={() => setMode('recovery')} />
  ) : (
    <RecoveryForm onUseCode={() => setMode('code')} />
  );
}

function useFinish() {
  const router = useRouter();
  return (error: unknown) => {
    // The pending sign-in was ended (too many wrong codes or it expired): start again.
    if (error instanceof ApiRequestError && error.status === 401) {
      router.replace('/login?expired=1');
      return true;
    }
    return false;
  };
}

function CodeForm({ onUseRecovery }: { onUseRecovery: () => void }) {
  const router = useRouter();
  const restart = useFinish();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    resetField,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof codeForm>>({
    resolver: zodResolver(codeForm),
    defaultValues: { code: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api('/admin/auth/totp/verify', { body: values });
      router.replace('/');
      router.refresh();
    } catch (error) {
      if (restart(error)) return;
      resetField('code');
      setFormError(applyServerErrors(error, setError, ['code']));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      {formError ? <Alert tone="error">{formError}</Alert> : null}
      <Field label="Authentication code" error={errors.code?.message}>
        <Input
          mono
          autoFocus
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={7}
          className="max-w-48 text-lg tracking-[0.2em]"
          {...register('code')}
        />
      </Field>
      <Button type="submit" loading={isSubmitting} className="w-full">
        Sign in
      </Button>
      <Button variant="link" className="self-start" onClick={onUseRecovery}>
        Use a recovery code instead
      </Button>
    </form>
  );
}

function RecoveryForm({ onUseCode }: { onUseCode: () => void }) {
  const router = useRouter();
  const restart = useFinish();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof recoveryForm>>({
    resolver: zodResolver(recoveryForm),
    defaultValues: { recoveryCode: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api('/admin/auth/totp/verify', { body: values });
      router.replace('/');
      router.refresh();
    } catch (error) {
      if (restart(error)) return;
      setFormError(applyServerErrors(error, setError, ['recoveryCode']));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      {formError ? <Alert tone="error">{formError}</Alert> : null}
      <Field
        label="Recovery code"
        hint="One of the ten codes you saved when you set up two-factor. Each code works once."
        error={errors.recoveryCode?.message}
      >
        <Input
          mono
          autoFocus
          autoComplete="off"
          placeholder="abcde-23456"
          className="max-w-56"
          {...register('recoveryCode')}
        />
      </Field>
      <Button type="submit" loading={isSubmitting} className="w-full">
        Sign in
      </Button>
      <Button variant="link" className="self-start" onClick={onUseCode}>
        Use a code from the app instead
      </Button>
    </form>
  );
}

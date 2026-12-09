'use client';

import { Alert, Button, Field, Input } from '@codeforge/ui';
import { api, applyServerErrors } from '@codeforge/ui/api';
import { nicknameSchema } from '@codeforge/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';

type Values = z.input<typeof nicknameSchema>;
type Output = z.output<typeof nicknameSchema>;

export function NicknameForm({ nickname }: { nickname: string }) {
  const router = useRouter();
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values, unknown, Output>({
    resolver: zodResolver(nicknameSchema),
    defaultValues: { nickname },
  });

  const onSubmit = handleSubmit(async (values) => {
    setMessage(null);
    try {
      const res = await api<{ shownAs: string }>('/learn/profile', {
        method: 'PATCH',
        body: { nickname: values.nickname ?? '' },
      });
      setMessage({ tone: 'success', text: `Saved. You now appear as “${res.shownAs}”.` });
      router.refresh();
    } catch (error) {
      setMessage({ tone: 'error', text: applyServerErrors(error, setError, ['nickname']) });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-md flex-col gap-4">
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      <Field
        label="Nickname (optional)"
        hint="3–30 letters, digits, spaces, dots or dashes. Leave empty to use your name."
        error={errors.nickname?.message}
      >
        <Input autoComplete="nickname" maxLength={30} {...register('nickname')} />
      </Field>
      <Button type="submit" variant="secondary" loading={isSubmitting} className="self-start">
        Save
      </Button>
    </form>
  );
}

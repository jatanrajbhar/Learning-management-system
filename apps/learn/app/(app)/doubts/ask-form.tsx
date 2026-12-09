'use client';

import { Alert, Button, Field, Input, Textarea } from '@codeforge/ui';
import { api, applyServerErrors } from '@codeforge/ui/api';
import { doubtCreateSchema, type DoubtCreateInput } from '@codeforge/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

export function AskForm({ lecture }: { lecture: { id: string; label: string; title: string } | null }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<DoubtCreateInput>({
    resolver: zodResolver(doubtCreateSchema),
    defaultValues: { subChapterId: lecture?.id, subject: '', body: '' },
  });

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const { id } = await api<{ id: string }>('/learn/doubts', { body: values });
      router.push(`/doubts/${id}`);
      router.refresh();
    } catch (error) {
      setFormError(applyServerErrors(error, setError, ['subChapterId', 'subject', 'body']));
    }
  });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      {formError ? <Alert tone="error">{formError}</Alert> : null}
      {lecture ? (
        <p className="rounded-sm bg-sunken px-3 py-2 text-sm text-ink-muted">
          About lecture <span className="figures">{lecture.label}</span> · {lecture.title}{' '}
          <Link href="/doubts" className="ml-1 text-primary underline underline-offset-4">
            Remove
          </Link>
        </p>
      ) : null}
      <Field label="Question in a line" error={errors.subject?.message} required>
        <Input placeholder="e.g. Why does my useEffect run twice?" {...register('subject')} />
      </Field>
      <Field
        label="Details"
        hint="What you tried, what you expected and what happened. Paste the relevant code."
        error={errors.body?.message}
        required
      >
        <Textarea rows={7} {...register('body')} />
      </Field>
      <Button type="submit" loading={isSubmitting} className="self-start">
        Send to faculty
      </Button>
    </form>
  );
}

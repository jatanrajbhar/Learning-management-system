'use client';

import { Alert, Button, Field, Textarea, toast } from '@codeforge/ui';
import { api, applyServerErrors } from '@codeforge/ui/api';
import { doubtReplySchema, type DoubtReplyInput } from '@codeforge/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

export function ReplyForm({ doubtId }: { doubtId: string }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<DoubtReplyInput>({ resolver: zodResolver(doubtReplySchema), defaultValues: { body: '' } });

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api(`/learn/doubts/${doubtId}/replies`, { body: values });
      reset({ body: '' });
      router.refresh();
    } catch (error) {
      setFormError(applyServerErrors(error, setError, ['body']));
    }
  });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {formError ? <Alert tone="error">{formError}</Alert> : null}
      <Field label="Your message" error={errors.body?.message}>
        <Textarea rows={4} {...register('body')} />
      </Field>
      <Button type="submit" loading={isSubmitting} className="self-start">
        Send
      </Button>
    </form>
  );
}

export function ResolveButton({ doubtId }: { doubtId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await api(`/learn/doubts/${doubtId}/resolve`, { method: 'POST', body: {} });
          toast({ tone: 'success', title: 'Marked as resolved' });
          router.refresh();
        } catch {
          toast({ tone: 'error', title: 'Could not update the question. Please try again.' });
        } finally {
          setBusy(false);
        }
      }}
    >
      Mark as resolved
    </Button>
  );
}

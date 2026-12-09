'use client';

import {
  Alert,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  Field,
  Input,
} from '@codeforge/ui';
import { api, applyServerErrors } from '@codeforge/ui/api';
import { confirmNameSchema } from '@codeforge/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';

type Values = z.input<typeof confirmNameSchema>;

/** One confirmation before the first certificate (SPEC §2.10); the server locks it afterwards. */
export function ConfirmNameForm({ fullName }: { fullName: string }) {
  const router = useRouter();
  const [checked, setChecked] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    getValues,
    formState: { errors },
  } = useForm<Values>({ resolver: zodResolver(confirmNameSchema), defaultValues: { fullName } });

  // First step: validate locally and show exactly what will be printed.
  const review = handleSubmit((values) => {
    setMessage(null);
    setChecked(confirmNameSchema.parse(values).fullName);
  });

  const confirm = async () => {
    setBusy(true);
    try {
      await api('/learn/certificates/confirm-name', { body: { fullName: getValues('fullName') } });
      setChecked(null);
      router.refresh();
    } catch (error) {
      setChecked(null);
      setMessage(applyServerErrors(error, setError, ['fullName']));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <form onSubmit={review} noValidate className="flex max-w-md flex-col gap-5">
        {message ? <Alert tone="error">{message}</Alert> : null}
        <Field
          label="Full name as it should appear"
          hint="Use your name as on your professional registration, with any initials."
          error={errors.fullName?.message}
        >
          <Input autoComplete="name" {...register('fullName')} />
        </Field>
        <Button type="submit" className="self-start">
          Review and confirm
        </Button>
      </form>

      <Dialog open={checked !== null} onOpenChange={(open) => (open ? null : setChecked(null))}>
        <DialogContent
          title="Print this name on your certificate?"
          description="You will not be able to change it yourself after this."
        >
          <p className="border-y border-rule py-4 text-center font-serif text-2xl">{checked}</p>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="secondary">Go back</Button>
            </DialogClose>
            <Button onClick={confirm} loading={busy}>
              Confirm and issue
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

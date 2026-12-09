'use client';

import { Alert, Button, Field, Input, Select, toast } from '@codeforge/ui';
import { api, applyServerErrors } from '@codeforge/ui/api';
import {
  GST_STATES,
  PROFESSION_LABELS,
  PROFESSIONS,
  profileUpdateSchema,
  type ProfileUpdateInput,
} from '@codeforge/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

const STATE_OPTIONS = GST_STATES.map((s) => ({ value: s.code, label: s.name })).sort((a, b) =>
  a.label.localeCompare(b.label),
);
const PROFESSION_OPTIONS = PROFESSIONS.map((p) => ({ value: p, label: PROFESSION_LABELS[p] }));

export function ProfileForm({
  initial,
  nameLocked,
}: {
  initial: ProfileUpdateInput;
  nameLocked: boolean;
}) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<ProfileUpdateInput>({
    resolver: zodResolver(profileUpdateSchema),
    defaultValues: initial,
  });

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api('/learn/account', { method: 'PATCH', body: values });
      reset(values);
      toast({ tone: 'success', title: 'Profile saved' });
      router.refresh();
    } catch (error) {
      setFormError(
        applyServerErrors(error, setError, ['fullName', 'mobile', 'stateCode', 'profession']),
      );
    }
  });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      {formError ? <Alert tone="error">{formError}</Alert> : null}

      <Field
        label="Full name"
        hint={nameLocked ? 'Locked: confirmed for your certificate.' : 'As it should appear on your certificate.'}
        error={errors.fullName?.message}
        required
      >
        <Input autoComplete="name" readOnly={nameLocked} {...register('fullName')} />
      </Field>

      <Field
        label="Mobile number"
        hint="10-digit Indian mobile number."
        error={errors.mobile?.message}
        required
      >
        <Input type="tel" inputMode="tel" autoComplete="tel-national" {...register('mobile')} />
      </Field>

      <Field label="State or union territory" error={errors.stateCode?.message} required>
        <Controller
          control={control}
          name="stateCode"
          render={({ field }) => (
            <Select
              aria-label="State or union territory"
              options={STATE_OPTIONS}
              value={field.value}
              onValueChange={field.onChange}
            />
          )}
        />
      </Field>

      <Field label="Profession" error={errors.profession?.message} required>
        <Controller
          control={control}
          name="profession"
          render={({ field }) => (
            <Select
              aria-label="Profession"
              options={PROFESSION_OPTIONS}
              value={field.value}
              onValueChange={field.onChange}
            />
          )}
        />
      </Field>

      <Button type="submit" loading={isSubmitting} disabled={!isDirty} className="self-start">
        Save changes
      </Button>
    </form>
  );
}

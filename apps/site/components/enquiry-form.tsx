'use client';

import { Alert, Button, Checkbox, Field, Input, Select, Textarea, Turnstile } from '@codeforge/ui';
import { api, applyServerErrors } from '@codeforge/ui/api';
import { enquirySchema, PROFESSION_LABELS, PROFESSIONS, type EnquiryInput } from '@codeforge/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { TURNSTILE_SITE_KEY } from '@/lib/site';

const PROFESSION_OPTIONS = PROFESSIONS.map((p) => ({ value: p, label: PROFESSION_LABELS[p] }));
const FIELDS = [
  'name',
  'email',
  'phone',
  'profession',
  'subject',
  'message',
  'consent',
  'turnstileToken',
] as const;

/** "Ask a question": Turnstile → API → ADMIN enquiries inbox + acknowledgement email. */
export function EnquiryForm() {
  const pathname = usePathname();
  const [sent, setSent] = useState<{ reference: string; email: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<EnquiryInput>({
    resolver: zodResolver(enquirySchema),
    defaultValues: {
      name: '',
      email: '',
      phone: '',
      subject: '',
      message: '',
      turnstileToken: '',
    } as Partial<EnquiryInput>,
  });
  const onToken = useCallback((token: string) => setValue('turnstileToken', token), [setValue]);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const res = await api<{ reference: string }>('/public/enquiries', {
        body: { ...values, sourcePage: pathname },
      });
      setSent({ reference: res.reference, email: values.email });
    } catch (error) {
      setFormError(applyServerErrors(error, setError, FIELDS));
      setTurnstileReset((n) => n + 1);
    }
  });

  if (sent) {
    return (
      <Alert tone="success" title={`Thank you. Your reference is ${sent.reference}.`}>
        We have sent a copy of your question to {sent.email}. A member of our team will reply by
        email, normally within two working days.
      </Alert>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-xl flex-col gap-5">
      {formError ? <Alert tone="error">{formError}</Alert> : null}
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Name" error={errors.name?.message} required>
          <Input autoComplete="name" {...register('name')} />
        </Field>
        <Field label="Email" error={errors.email?.message} required>
          <Input type="email" autoComplete="email" inputMode="email" {...register('email')} />
        </Field>
        <Field label="Mobile (optional)" error={errors.phone?.message}>
          <Input type="tel" autoComplete="tel-national" inputMode="tel" {...register('phone')} />
        </Field>
        <Field label="Profession (optional)" error={errors.profession?.message}>
          <Controller
            control={control}
            name="profession"
            render={({ field }) => (
              <Select
                options={PROFESSION_OPTIONS}
                value={field.value || undefined}
                onValueChange={field.onChange}
                placeholder="Select"
              />
            )}
          />
        </Field>
      </div>
      <Field label="Subject" error={errors.subject?.message} required>
        <Input {...register('subject')} />
      </Field>
      <Field
        label="Your question"
        hint="Tell us what you want to know about the course. We cannot advise on a particular matter."
        error={errors.message?.message}
        required
      >
        <Textarea rows={6} {...register('message')} />
      </Field>
      <Controller
        control={control}
        name="consent"
        render={({ field }) => (
          <Checkbox
            label={
              <>
                I agree that Webwright Academy may use these details to reply to me, as described in
                the{' '}
                <Link href="/legal/privacy" className="text-primary underline underline-offset-4">
                  Privacy Policy
                </Link>
                .
              </>
            }
            checked={field.value === true}
            onCheckedChange={(v) => field.onChange(v === true ? true : undefined)}
            error={errors.consent?.message}
          />
        )}
      />
      <Turnstile siteKey={TURNSTILE_SITE_KEY} onToken={onToken} resetKey={turnstileReset} />
      {errors.turnstileToken?.message ? (
        <p className="text-sm text-error">{errors.turnstileToken.message}</p>
      ) : null}
      <Button type="submit" loading={isSubmitting} className="self-start">
        Send question
      </Button>
    </form>
  );
}

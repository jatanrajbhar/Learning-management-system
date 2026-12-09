'use client';

import { Alert, Button, Checkbox, Field, Input, PasswordInput, Select } from '@codeforge/ui';
import { api, applyServerErrors } from '@codeforge/ui/api';
import {
  AUTH,
  GST_STATES,
  PROFESSION_LABELS,
  PROFESSIONS,
  registerSchema,
  type RegisterInput,
} from '@codeforge/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { useCallback, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Turnstile } from '@/components/turnstile';
import { siteLinks } from '@/lib/links';

const STATE_OPTIONS = GST_STATES.map((s) => ({ value: s.code, label: s.name })).sort((a, b) =>
  a.label.localeCompare(b.label),
);
const PROFESSION_OPTIONS = PROFESSIONS.map((p) => ({ value: p, label: PROFESSION_LABELS[p] }));

const FIELDS = [
  'fullName',
  'email',
  'mobile',
  'password',
  'stateCode',
  'profession',
  'referralCode',
  'acceptTerms',
  'turnstileToken',
] as const;

export function RegisterForm({ next, referralCode }: { next: string; referralCode: string }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      fullName: '',
      email: '',
      mobile: '',
      password: '',
      referralCode,
      marketingOptIn: false,
      turnstileToken: '',
    } as Partial<RegisterInput>,
  });

  const onToken = useCallback((token: string) => setValue('turnstileToken', token), [setValue]);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api('/auth/register', { body: values });
      router.replace(next === '/dashboard' ? '/dashboard?welcome=1' : next);
      router.refresh();
    } catch (error) {
      setFormError(applyServerErrors(error, setError, FIELDS));
      setTurnstileReset((n) => n + 1);
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      {formError ? <Alert tone="error">{formError}</Alert> : null}

      <Field
        label="Full name"
        hint="As it should appear on your certificate."
        error={errors.fullName?.message}
        required
      >
        <Input autoComplete="name" autoFocus {...register('fullName')} />
      </Field>

      <Field label="Email" error={errors.email?.message} required>
        <Input type="email" autoComplete="email" inputMode="email" {...register('email')} />
      </Field>

      <Field
        label="Mobile number"
        hint="10-digit Indian mobile number."
        error={errors.mobile?.message}
        required
      >
        <Input
          type="tel"
          autoComplete="tel-national"
          inputMode="tel"
          placeholder="98765 43210"
          {...register('mobile')}
        />
      </Field>

      <Field
        label="Password"
        hint={`At least ${AUTH.PASSWORD_MIN_LENGTH} characters. A short phrase is easier to remember than a complex word.`}
        error={errors.password?.message}
        required
      >
        <PasswordInput autoComplete="new-password" {...register('password')} />
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="State or union territory" error={errors.stateCode?.message} required>
          <Controller
            control={control}
            name="stateCode"
            render={({ field }) => (
              <Select
                options={STATE_OPTIONS}
                value={field.value}
                onValueChange={field.onChange}
                placeholder="Select"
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
                options={PROFESSION_OPTIONS}
                value={field.value}
                onValueChange={field.onChange}
                placeholder="Select"
              />
            )}
          />
        </Field>
      </div>

      <Field label="Referral code (optional)" error={errors.referralCode?.message}>
        <Input
          mono
          autoCapitalize="characters"
          maxLength={8}
          placeholder="ABCD2345"
          {...register('referralCode')}
        />
      </Field>

      <div className="flex flex-col gap-3 border-t border-rule pt-5">
        <Controller
          control={control}
          name="acceptTerms"
          render={({ field }) => (
            <Checkbox
              label={
                <>
                  I agree to the{' '}
                  <a
                    className="text-primary underline underline-offset-4"
                    href={siteLinks.terms}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Terms of Use
                  </a>{' '}
                  and{' '}
                  <a
                    className="text-primary underline underline-offset-4"
                    href={siteLinks.privacy}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Privacy Policy
                  </a>
                  .
                </>
              }
              checked={field.value === true}
              onCheckedChange={(v) => field.onChange(v === true ? true : undefined)}
              error={errors.acceptTerms?.message}
            />
          )}
        />
        <Controller
          control={control}
          name="marketingOptIn"
          render={({ field }) => (
            <Checkbox
              label="Email me about new courses and live classes (optional)"
              description="You can unsubscribe at any time."
              checked={field.value === true}
              onCheckedChange={(v) => field.onChange(v === true)}
            />
          )}
        />
      </div>

      <Turnstile onToken={onToken} resetKey={turnstileReset} />
      {errors.turnstileToken?.message ? (
        <p className="text-sm text-error">{errors.turnstileToken.message}</p>
      ) : null}

      <Button type="submit" size="lg" loading={isSubmitting} className="w-full">
        Create account
      </Button>
    </form>
  );
}

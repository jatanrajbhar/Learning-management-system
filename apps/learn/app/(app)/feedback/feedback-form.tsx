'use client';

import { Alert, Button, Field, Select, Textarea } from '@codeforge/ui';
import { api, applyServerErrors } from '@codeforge/ui/api';
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_CATEGORY_LABELS,
  feedbackSchema,
  type FeedbackInput,
} from '@codeforge/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { Star } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

const CATEGORY_OPTIONS = FEEDBACK_CATEGORIES.map((value) => ({
  value,
  label: FEEDBACK_CATEGORY_LABELS[value],
}));
/** Radix Select cannot represent an empty-string item, so "no course" gets its own sentinel. */
const GENERAL = '__general__';

/** A five-star rating, keyboard- and screen-reader-accessible as a radio group. */
function StarRating({
  value,
  onChange,
  error,
}: {
  value: number | undefined;
  onChange: (n: number) => void;
  error?: string;
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium text-ink">
        Your rating{' '}
        <span aria-hidden className="text-error">
          *
        </span>
      </legend>
      <div role="radiogroup" aria-label="Your rating" className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((n) => {
          const filled = value !== undefined && value >= n;
          return (
            <label
              key={n}
              className="cursor-pointer rounded-sm p-0.5 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus"
            >
              <input
                type="radio"
                name="rating"
                value={n}
                checked={value === n}
                onChange={() => onChange(n)}
                className="sr-only"
              />
              <Star
                size={28}
                strokeWidth={1.5}
                className={filled ? 'text-accent' : 'text-rule-strong'}
                fill={filled ? 'currentColor' : 'none'}
              />
              <span className="sr-only">
                {n} star{n > 1 ? 's' : ''}
              </span>
            </label>
          );
        })}
      </div>
      {error ? <p className="mt-1 text-sm text-error">{error}</p> : null}
    </fieldset>
  );
}

export function FeedbackForm({ courses }: { courses: { id: string; title: string }[] }) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FeedbackInput>({
    resolver: zodResolver(feedbackSchema),
    defaultValues: { category: 'PLATFORM', courseId: undefined, rating: undefined, message: '' },
  });

  const submit = handleSubmit(async (values) => {
    setMessage(null);
    setSent(false);
    try {
      await api('/learn/feedback', { body: values });
      setSent(true);
      reset({ category: 'PLATFORM', courseId: undefined, rating: undefined, message: '' });
      router.refresh();
    } catch (error) {
      setMessage(applyServerErrors(error, setError, ['category', 'courseId', 'rating', 'message']));
    }
  });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      {sent ? (
        <Alert tone="success">Thank you — your feedback has been sent to the academy.</Alert>
      ) : null}
      {message ? <Alert tone="error">{message}</Alert> : null}

      <Field label="What is this about?" error={errors.category?.message} required>
        <Controller
          control={control}
          name="category"
          render={({ field }) => (
            <Select
              aria-label="What is this about?"
              options={CATEGORY_OPTIONS}
              value={field.value}
              onValueChange={field.onChange}
            />
          )}
        />
      </Field>

      {courses.length ? (
        <Field
          label="Course (optional)"
          hint="Leave this as general feedback, or pick a course it concerns."
          error={errors.courseId?.message}
        >
          <Controller
            control={control}
            name="courseId"
            render={({ field }) => (
              <Select
                aria-label="Course (optional)"
                options={[
                  { value: GENERAL, label: 'General feedback' },
                  ...courses.map((c) => ({ value: c.id, label: c.title })),
                ]}
                value={field.value ?? GENERAL}
                onValueChange={(v) => field.onChange(v === GENERAL ? undefined : v)}
              />
            )}
          />
        </Field>
      ) : null}

      <Controller
        control={control}
        name="rating"
        render={({ field }) => (
          <StarRating
            value={field.value}
            onChange={field.onChange}
            error={errors.rating?.message}
          />
        )}
      />

      <Field label="Your message" error={errors.message?.message} required>
        <Textarea
          rows={5}
          placeholder="What went well, and what we should improve…"
          {...register('message')}
        />
      </Field>

      <Button type="submit" loading={isSubmitting} className="self-start">
        Send feedback
      </Button>
    </form>
  );
}

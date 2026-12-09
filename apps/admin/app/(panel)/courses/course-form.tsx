'use client';

import { Button, Checkbox, Field, Input, Textarea } from '@codeforge/ui';
import { courseInputSchema, type CourseInput } from '@codeforge/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { FormError, serverFieldErrors } from '@/components/common';
import { toSlug } from '@/lib/can';
import { useApi } from '@/lib/query';

interface FacultyOption {
  id: string;
  name: string;
}

export interface CourseFormValues {
  title: string;
  slug: string;
  subtitle: string | null;
  description: string;
  pricePaise: number;
  priceIncludesGst: boolean;
  validityDays: number;
  facultyIds: string[];
}

const FIELDS = [
  'title',
  'slug',
  'subtitle',
  'description',
  'priceRupees',
  'priceIncludesGst',
  'validityDays',
  'facultyIds',
] as const;

/** Create or edit a course's details. */
export function CourseForm({
  initial,
  submitLabel,
  onSubmit,
}: {
  initial?: CourseFormValues;
  submitLabel: string;
  onSubmit: (values: CourseInput) => Promise<unknown>;
}) {
  const faculty = useApi<{ faculty: FacultyOption[] }>('/admin/faculty');
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    getValues,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm<CourseInput>({
    // raw: send what was typed; the API converts rupees to paise (converting twice would multiply by 100 again).
    resolver: zodResolver(courseInputSchema, undefined, { raw: true }),
    defaultValues: initial
      ? {
          ...initial,
          subtitle: initial.subtitle ?? '',
          priceRupees: String(initial.pricePaise / 100),
        }
      : {
          title: '',
          slug: '',
          subtitle: '',
          description: '',
          priceRupees: '',
          priceIncludesGst: true,
          validityDays: 365,
          facultyIds: [],
        },
  });

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await onSubmit(values);
    } catch (error) {
      const { message, fields } = serverFieldErrors(error);
      for (const [k, v] of Object.entries(fields)) {
        if ((FIELDS as readonly string[]).includes(k))
          setError(k as (typeof FIELDS)[number], { message: v });
      }
      setFormError(message);
    }
  });

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <FormError message={formError} />
      <Field label="Title" error={errors.title?.message} required>
        <Input
          {...register('title', {
            onChange: (e) => {
              if (!initial && !dirtyFields.slug) setValue('slug', toSlug(e.target.value));
            },
          })}
        />
      </Field>
      <Field
        label="Web address"
        hint={`webwrightacademy.com/courses/${getValues('slug') || '…'}`}
        error={errors.slug?.message}
        required
      >
        <Input mono {...register('slug')} />
      </Field>
      <Field label="Subtitle" error={errors.subtitle?.message}>
        <Input {...register('subtitle')} />
      </Field>
      <Field
        label="Description"
        hint="Shown on the course page and in search results."
        error={errors.description?.message}
        required
      >
        <Textarea rows={4} {...register('description')} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Price (₹)" error={errors.priceRupees?.message} required>
          <Input mono inputMode="decimal" {...register('priceRupees')} />
        </Field>
        <Field label="Access (days)" error={errors.validityDays?.message} required>
          <Input mono inputMode="numeric" {...register('validityDays')} />
        </Field>
      </div>
      <Controller
        control={control}
        name="priceIncludesGst"
        render={({ field }) => (
          <Checkbox
            label="The price includes GST"
            description="Unticked: GST is added on top at checkout."
            checked={field.value === true}
            onCheckedChange={(v) => field.onChange(v === true)}
          />
        )}
      />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Faculty</legend>
        {faculty.data?.faculty.length ? (
          <Controller
            control={control}
            name="facultyIds"
            render={({ field }) => (
              <div className="flex flex-col gap-2">
                {faculty.data!.faculty.map((f) => (
                  <Checkbox
                    key={f.id}
                    label={f.name}
                    checked={(field.value ?? []).includes(f.id)}
                    onCheckedChange={(v) =>
                      field.onChange(
                        v === true
                          ? [...(field.value ?? []), f.id]
                          : (field.value ?? []).filter((id) => id !== f.id),
                      )
                    }
                  />
                ))}
              </div>
            )}
          />
        ) : (
          <p className="text-sm text-ink-subtle">No faculty profiles yet.</p>
        )}
      </fieldset>
      <Button type="submit" loading={isSubmitting} className="self-start">
        {submitLabel}
      </Button>
    </form>
  );
}

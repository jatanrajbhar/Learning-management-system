'use client';

import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogTrigger,
  EmptyState,
  Field,
  Input,
  Textarea,
  toast,
} from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import { facultyInputSchema, PHOTO_MAX_BYTES, type FacultyInput } from '@codeforge/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { Radio, Video } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useCan } from '@/components/admin-context';
import { PageTitle } from '@/components/admin-shell';
import {
  ConfirmButton,
  FormError,
  LoadError,
  Loading,
  serverFieldErrors,
} from '@/components/common';
import { ReorderList } from '@/components/reorder-list';
import { toSlug } from '@/lib/can';
import { upload, useAction, useApi } from '@/lib/query';

interface Workload {
  liveClassesHosted: number;
  liveMinutesHosted: number;
  lecturesPublished: number;
  recordedMinutesPublished: number;
}

interface Faculty {
  id: string;
  name: string;
  slug: string;
  designation: string;
  bio: string;
  published: boolean;
  hasPhoto: boolean;
  courses: { id: string; title: string }[];
  workload: Workload;
}

function hours(minutes: number): string {
  return (minutes / 60).toFixed(1);
}

const KEY = '/admin/faculty';

export default function FacultyPage() {
  const canWrite = useCan('faculty.write');
  const { data, error, isLoading } = useApi<{ faculty: Faculty[] }>(KEY);
  const reorder = useAction(
    (ids: string[]) => api(`${KEY}/order`, { method: 'PUT', body: { ids } }),
    { invalidate: [KEY] },
  );

  return (
    <>
      <PageTitle
        eyebrow="Courses"
        title="Faculty"
        actions={canWrite ? <FacultyDialog trigger={<Button>New profile</Button>} /> : null}
      >
        Profiles shown on the public site. Use real photographs only.
      </PageTitle>
      {isLoading ? (
        <Loading />
      ) : error ? (
        <LoadError error={error} />
      ) : !data?.faculty.length ? (
        <EmptyState title="No faculty profiles yet" />
      ) : (
        <ReorderList
          items={data.faculty}
          getId={(f) => f.id}
          getName={(f) => f.name}
          disabled={!canWrite}
          onReorder={(ids) => reorder.mutate(ids)}
          render={(f) => <FacultyRow faculty={f} canWrite={canWrite} />}
        />
      )}
    </>
  );
}

function FacultyRow({ faculty, canWrite }: { faculty: Faculty; canWrite: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const sendPhoto = useAction((form: FormData) => upload(`${KEY}/${faculty.id}/photo`, form), {
    invalidate: [KEY],
    success: 'Photograph uploaded.',
  });
  const removePhoto = useAction(() => api(`${KEY}/${faculty.id}/photo`, { method: 'DELETE' }), {
    invalidate: [KEY],
    success: 'Photograph removed.',
  });
  const remove = useAction(() => api(`${KEY}/${faculty.id}`, { method: 'DELETE' }), {
    invalidate: [KEY],
    success: 'Profile deleted.',
  });

  return (
    <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{faculty.name}</span>
          <Badge tone={faculty.published ? 'success' : 'neutral'}>
            {faculty.published ? 'Published' : 'Hidden'}
          </Badge>
          <Badge tone={faculty.hasPhoto ? 'primary' : 'warning'}>
            {faculty.hasPhoto ? 'Photograph' : 'No photograph'}
          </Badge>
        </span>
        <span className="text-sm text-ink-muted">{faculty.designation}</span>
        {faculty.courses.length ? (
          <span className="text-xs text-ink-subtle">
            Teaches: {faculty.courses.map((c) => c.title).join(', ')}
          </span>
        ) : null}
        <dl className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-xs text-ink-subtle">
          <div className="flex items-center gap-1.5">
            <Radio size={14} strokeWidth={1.5} aria-hidden />
            <dt className="sr-only">Live classes hosted</dt>
            <dd>
              {faculty.workload.liveClassesHosted} live{' '}
              {faculty.workload.liveClassesHosted === 1 ? 'class' : 'classes'} ·{' '}
              {hours(faculty.workload.liveMinutesHosted)} hrs
            </dd>
          </div>
          <div className="flex items-center gap-1.5">
            <Video size={14} strokeWidth={1.5} aria-hidden />
            <dt className="sr-only">Lectures published</dt>
            <dd>
              {faculty.workload.lecturesPublished}{' '}
              {faculty.workload.lecturesPublished === 1 ? 'lecture' : 'lectures'} ·{' '}
              {hours(faculty.workload.recordedMinutesPublished)} hrs recorded
            </dd>
          </div>
          <Link
            href={`/faculty/${faculty.id}`}
            className="font-medium text-primary hover:underline"
          >
            Full workload
          </Link>
        </dl>
      </div>
      {canWrite ? (
        <div className="flex flex-wrap gap-2">
          <FacultyDialog
            faculty={faculty}
            trigger={
              <Button size="sm" variant="secondary">
                Edit
              </Button>
            }
          />
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            aria-label={`Photograph of ${faculty.name}`}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              if (file.size > PHOTO_MAX_BYTES)
                return void toast({ title: 'Photographs can be up to 3 MB.', tone: 'error' });
              const form = new FormData();
              form.set('file', file);
              sendPhoto.mutate(form);
              e.target.value = '';
            }}
          />
          <Button
            size="sm"
            variant="secondary"
            loading={sendPhoto.isPending}
            onClick={() => fileRef.current?.click()}
          >
            {faculty.hasPhoto ? 'Replace photograph' : 'Upload photograph'}
          </Button>
          {faculty.hasPhoto ? (
            <Button
              size="sm"
              variant="ghost"
              loading={removePhoto.isPending}
              onClick={() => removePhoto.mutate(undefined)}
            >
              Remove photograph
            </Button>
          ) : null}
          <ConfirmButton
            label="Delete"
            title={`Delete ${faculty.name}?`}
            description="The profile is removed from the site and from any course it is linked to."
            confirmLabel="Delete profile"
            onConfirm={() => remove.mutateAsync(undefined)}
          />
        </div>
      ) : null}
    </div>
  );
}

function FacultyDialog({ faculty, trigger }: { faculty?: Faculty; trigger: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const save = useAction(
    (values: FacultyInput) =>
      faculty
        ? api(`${KEY}/${faculty.id}`, { method: 'PATCH', body: values })
        : api(KEY, { body: values }),
    {
      invalidate: [KEY],
      success: faculty ? 'Profile saved.' : 'Profile created.',
      silentError: true,
    },
  );
  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm<FacultyInput>({
    resolver: zodResolver(facultyInputSchema),
    defaultValues: faculty ?? { name: '', slug: '', designation: '', bio: '', published: false },
  });

  const submit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await save.mutateAsync(values);
      setOpen(false);
    } catch (error) {
      const { message, fields } = serverFieldErrors(error);
      for (const [k, v] of Object.entries(fields))
        setError(k as keyof FacultyInput, { message: v });
      setFormError(message);
    }
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent title={faculty ? `Edit ${faculty.name}` : 'New faculty profile'} size="lg">
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <FormError message={formError} />
          <Field label="Name" error={errors.name?.message} required>
            <Input
              {...register('name', {
                onChange: (e) =>
                  !faculty && !dirtyFields.slug && setValue('slug', toSlug(e.target.value)),
              })}
            />
          </Field>
          <Field label="Web address" error={errors.slug?.message} required>
            <Input mono {...register('slug')} />
          </Field>
          <Field
            label="Designation"
            hint="For example: Senior Full-Stack Engineer; former Staff Engineer at a product company."
            error={errors.designation?.message}
            required
          >
            <Input {...register('designation')} />
          </Field>
          <Field label="Biography" error={errors.bio?.message} required>
            <Textarea rows={6} {...register('bio')} />
          </Field>
          <Controller
            control={control}
            name="published"
            render={({ field }) => (
              <Checkbox
                label="Show on the public site"
                checked={field.value === true}
                onCheckedChange={(v) => field.onChange(v === true)}
              />
            )}
          />
          <Button type="submit" loading={isSubmitting} className="self-start">
            {faculty ? 'Save profile' : 'Create profile'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

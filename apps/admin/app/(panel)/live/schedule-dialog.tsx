'use client';

import {
  Button,
  Dialog,
  DialogContent,
  DialogTrigger,
  Field,
  Input,
  Select,
  Textarea,
} from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import { useState, type ReactNode } from 'react';
import { FormError, serverFieldErrors } from '@/components/common';
import { useAction, useApi } from '@/lib/query';

interface Options {
  courses: { id: string; title: string; status: string }[];
  hosts: { id: string; fullName: string }[];
}

export interface LiveClassFields {
  id?: string;
  courseId: string;
  title: string;
  description: string | null;
  scheduledStartAt: string;
  scheduledDurationMin: number;
  hostAdminId: string;
}

/** "2026-12-03T19:00" in the browser's local time, for <input type="datetime-local">. */
const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Schedule or edit a live class (SPEC §2.8). Students are reminded 24 h and 15 min before. */
export function ScheduleDialog({
  existing,
  trigger,
}: {
  existing?: LiveClassFields;
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { data: options } = useApi<Options>(open ? '/admin/live-classes/options' : null);
  const [form, setForm] = useState(() => ({
    courseId: existing?.courseId ?? '',
    title: existing?.title ?? '',
    description: existing?.description ?? '',
    start: existing ? toLocalInput(existing.scheduledStartAt) : '',
    duration: String(existing?.scheduledDurationMin ?? 60),
    hostAdminId: existing?.hostAdminId ?? '',
  }));
  const [errors, setErrors] = useState<{ message: string | null; fields: Record<string, string> }>({
    message: null,
    fields: {},
  });
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const save = useAction(
    () => {
      const body = {
        courseId: form.courseId,
        title: form.title,
        description: form.description,
        scheduledStartAt: form.start ? new Date(form.start).toISOString() : '',
        scheduledDurationMin: form.duration,
        ...(form.hostAdminId ? { hostAdminId: form.hostAdminId } : {}),
      };
      return existing?.id
        ? api(`/admin/live-classes/${existing.id}`, { method: 'PATCH', body })
        : api('/admin/live-classes', { body });
    },
    {
      invalidate: ['/admin/live-classes'],
      success: existing
        ? 'Class updated.'
        : 'Class scheduled. Students are reminded 24 hours and 15 minutes before.',
      silentError: true,
    },
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent title={existing ? 'Edit live class' : 'Schedule a live class'} size="lg">
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setErrors({ message: null, fields: {} });
            try {
              await save.mutateAsync(undefined);
              setOpen(false);
            } catch (error) {
              setErrors(serverFieldErrors(error));
            }
          }}
        >
          <FormError message={errors.message} />
          <Field
            label="Course"
            hint="Only subscribers of this course can join."
            error={errors.fields.courseId}
          >
            <Select
              value={form.courseId || undefined}
              onValueChange={set('courseId')}
              placeholder="Choose a course"
              options={(options?.courses ?? []).map((c) => ({ value: c.id, label: c.title }))}
            />
          </Field>
          <Field label="Title" error={errors.fields.title}>
            <Input
              value={form.title}
              onChange={(e) => set('title')(e.target.value)}
              maxLength={160}
            />
          </Field>
          <Field label="What will be covered" error={errors.fields.description}>
            <Textarea
              rows={3}
              value={form.description}
              onChange={(e) => set('description')(e.target.value)}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-[1fr_9rem]">
            <Field label="Starts (your local time)" error={errors.fields.scheduledStartAt}>
              <Input
                type="datetime-local"
                value={form.start}
                onChange={(e) => set('start')(e.target.value)}
              />
            </Field>
            <Field label="Minutes" error={errors.fields.scheduledDurationMin}>
              <Input
                mono
                inputMode="numeric"
                value={form.duration}
                onChange={(e) => set('duration')(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Host" hint="Defaults to you." error={errors.fields.hostAdminId}>
            <Select
              value={form.hostAdminId || undefined}
              onValueChange={set('hostAdminId')}
              placeholder="Me"
              options={(options?.hosts ?? []).map((h) => ({ value: h.id, label: h.fullName }))}
            />
          </Field>
          <Button type="submit" loading={save.isPending} className="self-start">
            {existing ? 'Save changes' : 'Schedule class'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

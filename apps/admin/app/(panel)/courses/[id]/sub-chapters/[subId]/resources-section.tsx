'use client';

import { Button, Field, Input } from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import { RESOURCE_MAX_BYTES } from '@codeforge/validation';
import { useRef, useState } from 'react';
import { Panel } from '@/components/admin-shell';
import { ConfirmButton, FormError, serverFieldErrors } from '@/components/common';
import { ReorderList } from '@/components/reorder-list';
import { upload, useAction } from '@/lib/query';
import type { SubChapterDetail } from './types';

const size = (bytes: number) =>
  bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;

export function ResourcesSection({
  sub,
  path,
  canWrite,
}: {
  sub: SubChapterDetail;
  path: string;
  canWrite: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');
  const [errors, setErrors] = useState<{ message: string | null; fields: Record<string, string> }>({
    message: null,
    fields: {},
  });

  const send = useAction((form: FormData) => upload(`${path}/resources`, form), {
    invalidate: [path, '/admin/courses/'],
    success: 'PDF uploaded.',
    silentError: true,
  });
  const reorder = useAction(
    (ids: string[]) => api(`${path}/resources/order`, { method: 'PUT', body: { ids } }),
    { invalidate: [path] },
  );
  const remove = useAction((id: string) => api(`/admin/resources/${id}`, { method: 'DELETE' }), {
    invalidate: [path, '/admin/courses/'],
    success: 'PDF deleted.',
  });

  return (
    <Panel
      title="Study PDFs"
      description="Students read these in the in-app viewer with their name stamped on every page. They are never offered as downloads."
    >
      {sub.resources.length ? (
        <ReorderList
          items={sub.resources}
          getId={(r) => r.id}
          getName={(r) => r.title}
          disabled={!canWrite}
          onReorder={(ids) => reorder.mutate(ids)}
          render={(r) => (
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-medium">{r.title}</span>
              <span className="figures text-xs text-ink-subtle">
                {size(r.fileSizeBytes)}
                {r.pageCount ? ` · ${r.pageCount} pages` : ''}
              </span>
              <span className="ml-auto flex gap-2">
                <Button asChild size="sm" variant="ghost">
                  <a href={`/api/admin/resources/${r.id}/file`} target="_blank" rel="noreferrer">
                    Open
                  </a>
                </Button>
                {canWrite ? (
                  <ConfirmButton
                    label="Delete"
                    title={`Delete “${r.title}”?`}
                    description="The file is removed from storage."
                    confirmLabel="Delete PDF"
                    onConfirm={() => remove.mutateAsync(r.id)}
                  />
                ) : null}
              </span>
            </div>
          )}
        />
      ) : (
        <p className="text-sm text-ink-subtle">No PDFs yet.</p>
      )}

      {canWrite ? (
        <form
          className="flex max-w-3xl flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setErrors({ message: null, fields: {} });
            const file = fileRef.current?.files?.[0];
            if (!file) return setErrors({ message: null, fields: { file: 'Choose a PDF file.' } });
            if (file.size > RESOURCE_MAX_BYTES)
              return setErrors({ message: null, fields: { file: 'PDFs can be up to 25 MB.' } });
            const form = new FormData();
            form.set('title', title || file.name.replace(/\.pdf$/i, ''));
            form.set('file', file);
            try {
              await send.mutateAsync(form);
              setTitle('');
              if (fileRef.current) fileRef.current.value = '';
            } catch (error) {
              setErrors(serverFieldErrors(error));
            }
          }}
        >
          <FormError message={errors.message} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Title" hint="Defaults to the file name." error={errors.fields.title}>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field label="PDF file" hint="Up to 25 MB." error={errors.fields.file}>
              <Input
                ref={fileRef}
                type="file"
                accept="application/pdf"
                className="py-1.5 text-sm file:mr-3 file:rounded-xs file:border-0 file:bg-sunken file:px-2 file:py-1"
              />
            </Field>
          </div>
          <Button type="submit" variant="secondary" loading={send.isPending} className="self-start">
            Upload PDF
          </Button>
        </form>
      ) : null}
    </Panel>
  );
}

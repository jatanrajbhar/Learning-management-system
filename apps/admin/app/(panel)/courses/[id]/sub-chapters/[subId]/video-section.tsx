'use client';

import {
  Button,
  Field,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
} from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import { useState } from 'react';
import { Panel } from '@/components/admin-shell';
import { ConfirmButton, FormError, serverFieldErrors, StatusBadge } from '@/components/common';
import { useAction } from '@/lib/query';
import type { SubChapterDetail } from './types';

const PROVIDERS = [
  { value: 'VDOCIPHER', label: 'VdoCipher (DRM)' },
  { value: 'DEV_LOCAL', label: 'Local file (dev only)' },
];

export function VideoSection({
  sub,
  path,
  canWrite,
}: {
  sub: SubChapterDetail;
  path: string;
  canWrite: boolean;
}) {
  const [provider, setProvider] = useState<'VDOCIPHER' | 'DEV_LOCAL'>(
    sub.video?.provider ?? 'VDOCIPHER',
  );
  const [externalId, setExternalId] = useState(sub.video?.externalId ?? '');
  const [minutes, setMinutes] = useState(
    sub.video ? String(Math.round(sub.video.durationSec / 60)) : '',
  );
  const [errors, setErrors] = useState<{ message: string | null; fields: Record<string, string> }>({
    message: null,
    fields: {},
  });
  const needsDuration = provider === 'DEV_LOCAL' || !sub.videoLookupAvailable;

  const link = useAction(
    () =>
      api(`${path}/video`, {
        method: 'PUT',
        body: { provider, externalId, ...(minutes ? { durationMinutes: Number(minutes) } : {}) },
      }),
    { invalidate: [path, '/admin/courses/'], success: 'Video linked.', silentError: true },
  );
  const unlink = useAction(() => api(`${path}/video`, { method: 'DELETE' }), {
    invalidate: [path, '/admin/courses/'],
    success: 'Video removed.',
  });

  return (
    <Panel
      title="Video"
      description={
        sub.videoLookupAvailable
          ? 'Paste the VdoCipher video id. Its running time and processing status are read from VdoCipher.'
          : 'VdoCipher is not connected on this server (no API secret), so enter the running time yourself.'
      }
    >
      {sub.video ? (
        <Table label="Linked video" density="compact" className="max-w-2xl">
          <TableBody>
            <TableRow>
              <TableHead scope="row" className="w-40">
                Host
              </TableHead>
              <TableCell>{PROVIDERS.find((p) => p.value === sub.video!.provider)?.label}</TableCell>
            </TableRow>
            <TableRow>
              <TableHead scope="row">Video id</TableHead>
              <TableCell className="figures break-all">{sub.video.externalId}</TableCell>
            </TableRow>
            <TableRow>
              <TableHead scope="row">Running time</TableHead>
              <TableCell className="figures">
                {Math.floor(sub.video.durationSec / 60)} min {sub.video.durationSec % 60} s
              </TableCell>
            </TableRow>
            <TableRow>
              <TableHead scope="row">Status</TableHead>
              <TableCell>
                <StatusBadge status={sub.video.status} />
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      ) : (
        <p className="text-sm text-ink-subtle">No video linked yet.</p>
      )}

      {canWrite ? (
        <form
          className="flex max-w-3xl flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setErrors({ message: null, fields: {} });
            try {
              await link.mutateAsync(undefined);
            } catch (error) {
              setErrors(serverFieldErrors(error));
            }
          }}
        >
          <FormError message={errors.message} />
          <div className="grid gap-4 sm:grid-cols-[16rem_minmax(0,1fr)_8rem]">
            <Field label="Host">
              <Select
                options={PROVIDERS}
                value={provider}
                onValueChange={(v) => setProvider(v as typeof provider)}
              />
            </Field>
            <Field label="Video id" error={errors.fields.externalId}>
              <Input
                mono
                value={externalId}
                onChange={(e) => setExternalId(e.target.value)}
                placeholder={provider === 'DEV_LOCAL' ? 'dev/videos/1-1.mp4' : ''}
              />
            </Field>
            {needsDuration ? (
              <Field label="Minutes" error={errors.fields.durationMinutes}>
                <Input
                  mono
                  inputMode="decimal"
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                />
              </Field>
            ) : null}
          </div>
          <div className="flex gap-2">
            <Button
              type="submit"
              variant="secondary"
              loading={link.isPending}
              disabled={externalId.trim().length < 3}
            >
              {sub.video ? 'Replace video' : 'Link video'}
            </Button>
            {sub.video ? (
              <ConfirmButton
                label="Remove video"
                title="Remove the video link?"
                description="Only possible while the sub-chapter is unpublished."
                confirmLabel="Remove"
                disabled={sub.status === 'PUBLISHED'}
                onConfirm={() => unlink.mutateAsync(undefined)}
              />
            ) : null}
          </div>
        </form>
      ) : null}
    </Panel>
  );
}

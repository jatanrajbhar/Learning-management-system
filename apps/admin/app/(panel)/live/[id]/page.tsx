'use client';

import {
  Alert,
  Button,
  Field,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import Link from 'next/link';
import { use, useState } from 'react';
import { useCan } from '@/components/admin-context';
import { PageTitle, Panel } from '@/components/admin-shell';
import {
  ConfirmButton,
  FormError,
  LoadError,
  Loading,
  serverFieldErrors,
  StatusBadge,
} from '@/components/common';
import { fmtDate } from '@/lib/can';
import { useAction, useApi } from '@/lib/query';
import { ScheduleDialog } from '../schedule-dialog';

interface Detail {
  id: string;
  title: string;
  description: string | null;
  status: 'SCHEDULED' | 'LIVE' | 'ENDED' | 'CANCELLED';
  scheduledStartAt: string;
  scheduledDurationMin: number;
  actualStartAt: string | null;
  actualEndAt: string | null;
  hostAdminId: string;
  courseId: string;
  recordingStatus: 'NONE' | 'RECORDING' | 'PROCESSING' | 'READY' | 'ATTACHED' | 'FAILED';
  recordingDurationSec: number | null;
  course: {
    id: string;
    title: string;
    slug: string;
    chapters: { id: string; title: string; position: number }[];
  };
  host: { id: string; fullName: string };
  recordingSubChapter: { id: string; title: string; status: string } | null;
  liveConfigured: boolean;
}
interface Analytics {
  uniqueViewers: number;
  peakConcurrent: number;
  averageMinutes: number;
  viewersNow: number;
  chatMessages: number;
  students: { userId: string; fullName: string; email: string; minutes: number; joins: number }[];
}

export default function LiveClassDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const path = `/admin/live-classes/${id}`;
  const { data: c, error, isLoading } = useApi<Detail>(path);
  const started = c && (c.status === 'LIVE' || c.status === 'ENDED');
  const { data: stats } = useApi<Analytics>(started ? `${path}/analytics` : null);
  const canHost = useCan('live.host');
  const cancel = useAction(() => api(`${path}/cancel`, { body: {} }), {
    invalidate: ['/admin/live-classes'],
    success: 'Class cancelled. Subscribed students have been emailed.',
  });

  if (isLoading) return <Loading />;
  if (error || !c) return <LoadError error={error} />;

  return (
    <>
      <PageTitle
        eyebrow={
          <Link href="/live" className="hover:text-ink">
            Live classes
          </Link>
        }
        title={c.title}
        actions={
          canHost ? (
            <>
              {c.status === 'SCHEDULED' ? (
                <ScheduleDialog
                  existing={{ ...c, hostAdminId: c.hostAdminId }}
                  trigger={<Button variant="secondary">Edit</Button>}
                />
              ) : null}
              {c.status === 'SCHEDULED' ? (
                <ConfirmButton
                  label="Cancel class"
                  variant="secondary"
                  title="Cancel this class?"
                  description="Subscribed students are emailed that it has been cancelled."
                  confirmLabel="Cancel class"
                  onConfirm={() => cancel.mutateAsync(undefined)}
                />
              ) : null}
              {c.status === 'SCHEDULED' || c.status === 'LIVE' ? (
                <Button asChild>
                  {/* A full page load, not client-side navigation: the studio's response is the
                      only one whose Permissions-Policy allows the camera, microphone and screen
                      sharing, and a browser keeps the policy of the page it first loaded. */}
                  <a href={`/live/${c.id}/studio`}>
                    {c.status === 'LIVE' ? 'Return to the studio' : 'Open the studio'}
                  </a>
                </Button>
              ) : null}
            </>
          ) : c.status === 'LIVE' ? (
            <Button asChild>
              <a href={`/live/${c.id}/studio`}>Moderate the chat</a>
            </Button>
          ) : null
        }
      >
        <span className="flex flex-wrap items-center gap-2">
          <StatusBadge status={c.status} />
          {c.course.title} · {fmtDate(c.scheduledStartAt)} · {c.scheduledDurationMin} min · host{' '}
          {c.host.fullName}
        </span>
      </PageTitle>

      {!c.liveConfigured ? (
        <Alert tone="warning" className="mb-6">
          LiveKit is not configured on this server, so the studio cannot open.
        </Alert>
      ) : null}

      <div className="flex flex-col gap-10">
        {c.description ? (
          <p className="max-w-reading text-sm text-ink-muted">{c.description}</p>
        ) : null}

        {started && stats ? (
          <Panel
            title="Attendance"
            description={
              c.status === 'LIVE'
                ? 'Updating as students join and leave.'
                : `Held ${fmtDate(c.actualStartAt)} – ${fmtDate(c.actualEndAt)}.`
            }
            actions={
              <span className="flex gap-2">
                <Button asChild size="sm" variant="ghost">
                  <a href={`/api${path}/attendance.csv`}>Attendance CSV</a>
                </Button>
                <Button asChild size="sm" variant="ghost">
                  <a href={`/api${path}/chat.csv`}>Chat transcript CSV</a>
                </Button>
              </span>
            }
          >
            <dl className="grid grid-cols-2 gap-px border border-rule bg-rule sm:grid-cols-4">
              {[
                ['Unique viewers', stats.uniqueViewers],
                ['Peak at once', stats.peakConcurrent],
                ['Average watch time', `${stats.averageMinutes} min`],
                [
                  c.status === 'LIVE' ? 'Watching now' : 'Chat messages',
                  c.status === 'LIVE' ? stats.viewersNow : stats.chatMessages,
                ],
              ].map(([k, v]) => (
                <div key={String(k)} className="flex flex-col gap-1 bg-surface px-4 py-3">
                  <dt className="text-xs text-ink-subtle">{k}</dt>
                  <dd className="figures text-lg">{v}</dd>
                </div>
              ))}
            </dl>
            {stats.students.length ? (
              <Table label="Minutes watched per student" density="compact">
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead numeric>Minutes watched</TableHead>
                    <TableHead numeric>Times joined</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stats.students.map((s) => (
                    <TableRow key={s.userId}>
                      <TableCell className="text-sm">
                        {s.fullName}
                        <span className="block text-xs text-ink-subtle">{s.email}</span>
                      </TableCell>
                      <TableCell numeric>{s.minutes.toFixed(1)}</TableCell>
                      <TableCell numeric>{s.joins}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <p className="text-sm text-ink-subtle">No students have joined yet.</p>
            )}
          </Panel>
        ) : null}

        {c.status !== 'SCHEDULED' && c.status !== 'CANCELLED' ? (
          <RecordingPanel c={c} path={path} />
        ) : null}
      </div>
    </>
  );
}

function RecordingPanel({ c, path }: { c: Detail; path: string }) {
  const canAttach = useCan('courses.write');
  const [chapterId, setChapterId] = useState(
    c.course.chapters[c.course.chapters.length - 1]?.id ?? '',
  );
  const [title, setTitle] = useState(`Live class recording: ${c.title}`);
  const [source, setSource] = useState<'vdocipher' | 'recording-file'>('vdocipher');
  const [videoId, setVideoId] = useState('');
  const [errors, setErrors] = useState<{ message: string | null; fields: Record<string, string> }>({
    message: null,
    fields: {},
  });
  const attach = useAction(
    () =>
      api(`${path}/recording/attach`, {
        body: { chapterId, title, source, vdocipherVideoId: videoId || undefined },
      }),
    {
      invalidate: ['/admin/live-classes', '/admin/courses'],
      success: 'Recording attached as an optional draft sub-chapter.',
      silentError: true,
    },
  );
  const minutes = c.recordingDurationSec ? Math.round(c.recordingDurationSec / 60) : null;

  return (
    <Panel
      title="Recording"
      description="Recorded with LiveKit Egress into private storage. Attached recordings are optional sub-chapters: they never hold back the next sub-chapter (decision D1)."
    >
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <StatusBadge status={c.recordingStatus === 'NONE' ? 'DRAFT' : c.recordingStatus} />
        {c.recordingStatus === 'NONE'
          ? 'This class was not recorded.'
          : c.recordingStatus === 'PROCESSING'
            ? 'The recording is being finished.'
            : c.recordingStatus === 'FAILED'
              ? 'The recording failed.'
              : minutes
                ? `${minutes} minutes.`
                : null}
      </p>
      {c.recordingStatus === 'READY' || c.recordingStatus === 'ATTACHED' ? (
        <Button asChild size="sm" variant="secondary" className="self-start">
          <a href={`/api${path}/recording/file`}>Download the MP4</a>
        </Button>
      ) : null}
      {c.recordingSubChapter ? (
        <p className="text-sm">
          Attached as{' '}
          <Link href={`/courses/${c.courseId}`} className="text-primary hover:underline">
            {c.recordingSubChapter.title}
          </Link>{' '}
          (
          {c.recordingSubChapter.status === 'PUBLISHED'
            ? 'published'
            : 'draft — publish it in the course builder'}
          ).
        </p>
      ) : canAttach && (c.recordingStatus === 'READY' || c.status === 'ENDED') ? (
        <form
          className="grid max-w-3xl gap-4 sm:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setErrors({ message: null, fields: {} });
            try {
              await attach.mutateAsync(undefined);
            } catch (error) {
              setErrors(serverFieldErrors(error));
            }
          }}
        >
          <div className="sm:col-span-2">
            <FormError message={errors.message} />
          </div>
          <Field label="Chapter" error={errors.fields.chapterId}>
            <Select
              value={chapterId || undefined}
              onValueChange={setChapterId}
              options={c.course.chapters.map((ch) => ({
                value: ch.id,
                label: `${ch.position}. ${ch.title}`,
              }))}
            />
          </Field>
          <Field label="Sub-chapter title" error={errors.fields.title}>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="Video">
            <Select
              value={source}
              onValueChange={(v) => setSource(v as 'vdocipher' | 'recording-file')}
              options={[
                { value: 'vdocipher', label: 'Uploaded to VdoCipher' },
                {
                  value: 'recording-file',
                  label: 'The recording file (development only)',
                  disabled: c.recordingStatus !== 'READY',
                },
              ]}
            />
          </Field>
          {source === 'vdocipher' ? (
            <Field
              label="VdoCipher video id"
              hint="Download the MP4, upload it to VdoCipher, then paste its id."
              error={errors.fields.vdocipherVideoId}
            >
              <Input mono value={videoId} onChange={(e) => setVideoId(e.target.value)} />
            </Field>
          ) : null}
          <Button type="submit" loading={attach.isPending} className="self-start sm:col-span-2">
            Attach as a sub-chapter
          </Button>
        </form>
      ) : null}
    </Panel>
  );
}

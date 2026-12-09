'use client';

import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogTrigger,
  EmptyState,
  Field,
  Input,
} from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import type { CourseInput } from '@codeforge/validation';
import Link from 'next/link';
import { use, useState, type FormEvent } from 'react';
import { useCan } from '@/components/admin-context';
import { PageTitle, Panel } from '@/components/admin-shell';
import { ConfirmButton, LoadError, Loading, StatusBadge } from '@/components/common';
import { ReorderList } from '@/components/reorder-list';
import { rupees } from '@/lib/can';
import { useAction, useApi } from '@/lib/query';
import { CourseForm } from '../course-form';

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

interface SubChapterRow {
  id: string;
  title: string;
  position: number;
  status: string;
  isRequired: boolean;
  video: { durationSec: number; status: string } | null;
  quiz: { status: string; questionCount: number } | null;
  resourceCount: number;
  problems: string[];
}
interface ChapterRow {
  id: string;
  title: string;
  summary: string | null;
  position: number;
  status: string;
  subChapters: SubChapterRow[];
}
interface CourseDetail {
  id: string;
  title: string;
  slug: string;
  subtitle: string | null;
  description: string;
  status: string;
  pricePaise: number;
  priceIncludesGst: boolean;
  validityDays: number;
  faculty: { faculty: { id: string; name: string } }[];
  chapters: ChapterRow[];
  _count: { entitlements: number; orders: number };
}

export default function CourseBuilderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const path = `/admin/courses/${id}`;
  const canWrite = useCan('courses.write');
  const { data: course, error, isLoading } = useApi<CourseDetail>(path);
  const [editOpen, setEditOpen] = useState(false);

  // Form errors are shown inside the form, so no toast for them.
  const updateCourse = useAction(
    (values: CourseInput) => api(path, { method: 'PATCH', body: values }),
    {
      invalidate: ['/admin/courses'],
      success: 'Course details saved.',
      silentError: true,
    },
  );
  const setStatus = useAction((status: string) => api(`${path}/status`, { body: { status } }), {
    invalidate: ['/admin/courses'],
    success: 'Course status updated.',
  });
  const reorderChapters = useAction(
    (ids: string[]) => api(`${path}/chapters/order`, { method: 'PUT', body: { ids } }),
    {
      invalidate: [path],
    },
  );
  const addChapter = useAction((title: string) => api(`${path}/chapters`, { body: { title } }), {
    invalidate: [path],
    success: 'Chapter added.',
  });

  if (isLoading) return <Loading />;
  if (error || !course) return <LoadError error={error} />;

  const totalMinutes = Math.round(
    course.chapters
      .flatMap((c) => c.subChapters)
      .reduce((sum, s) => sum + (s.video?.durationSec ?? 0), 0) / 60,
  );
  const notReady = course.chapters
    .flatMap((c) => c.subChapters)
    .filter((s) => s.problems.length).length;

  return (
    <>
      <PageTitle
        eyebrow={
          <Link href="/courses" className="hover:text-ink">
            Courses
          </Link>
        }
        title={course.title}
        actions={
          canWrite ? (
            <>
              <Dialog open={editOpen} onOpenChange={setEditOpen}>
                <DialogTrigger asChild>
                  <Button variant="secondary">Edit details</Button>
                </DialogTrigger>
                <DialogContent title="Course details" size="lg">
                  <CourseForm
                    submitLabel="Save details"
                    initial={{ ...course, facultyIds: course.faculty.map((f) => f.faculty.id) }}
                    onSubmit={async (values: CourseInput) => {
                      await updateCourse.mutateAsync(values);
                      setEditOpen(false);
                    }}
                  />
                </DialogContent>
              </Dialog>
              {course.status === 'PUBLISHED' ? (
                <ConfirmButton
                  label="Unpublish"
                  title="Unpublish this course?"
                  description="It disappears from the public site and the pricing page. Students who already bought it keep their access."
                  confirmLabel="Unpublish"
                  onConfirm={() => setStatus.mutateAsync('DRAFT')}
                />
              ) : (
                <Button loading={setStatus.isPending} onClick={() => setStatus.mutate('PUBLISHED')}>
                  Publish course
                </Button>
              )}
            </>
          ) : null
        }
      >
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <StatusBadge status={course.status} />
          <span className="figures">{rupees(course.pricePaise)}</span>
          {course.priceIncludesGst ? 'incl. GST' : '+ GST'} · {course.validityDays} days ·{' '}
          {course.chapters.length} chapters · {totalMinutes} min recorded ·{' '}
          {course._count.entitlements} students
          {course.status === 'PUBLISHED' ? (
            <a
              href={`${SITE}/courses/${course.slug}`}
              target="_blank"
              rel="noreferrer"
              className="text-primary underline underline-offset-4"
            >
              View on site
            </a>
          ) : null}
        </span>
      </PageTitle>

      {notReady ? (
        <Alert tone="warning" className="mb-6">
          {notReady} sub-chapter{notReady === 1 ? ' is' : 's are'} not ready to publish. Open each
          one to see what is missing.
        </Alert>
      ) : null}

      <Panel
        title="Chapters"
        description="Drag rows, or use the arrows, to change the order. Students take sub-chapters in this order."
      >
        {course.chapters.length === 0 ? (
          <EmptyState
            title="No chapters yet"
            description="Add the first chapter below."
            className="py-4"
          />
        ) : (
          <ReorderList
            items={course.chapters}
            getId={(c) => c.id}
            getName={(c) => c.title}
            disabled={!canWrite}
            onReorder={(ids) => reorderChapters.mutate(ids)}
            render={(chapter) => (
              <ChapterBlock chapter={chapter} coursePath={path} canWrite={canWrite} />
            )}
          />
        )}
        {canWrite ? (
          <AddForm
            label="New chapter title"
            button="Add chapter"
            busy={addChapter.isPending}
            onAdd={(t) => addChapter.mutateAsync(t)}
          />
        ) : null}
      </Panel>
    </>
  );
}

function ChapterBlock({
  chapter,
  coursePath,
  canWrite,
}: {
  chapter: ChapterRow;
  coursePath: string;
  canWrite: boolean;
}) {
  const chapterPath = `/admin/chapters/${chapter.id}`;
  const [renaming, setRenaming] = useState(false);
  const save = useAction(
    (body: { title: string; status: string }) =>
      api(chapterPath, { method: 'PATCH', body: { ...body, summary: chapter.summary ?? '' } }),
    { invalidate: [coursePath] },
  );
  const remove = useAction(() => api(chapterPath, { method: 'DELETE' }), {
    invalidate: [coursePath],
    success: 'Chapter deleted.',
  });
  const reorder = useAction(
    (ids: string[]) => api(`${chapterPath}/sub-chapters/order`, { method: 'PUT', body: { ids } }),
    {
      invalidate: [coursePath],
    },
  );
  const addSub = useAction(
    (title: string) => api(`${chapterPath}/sub-chapters`, { body: { title } }),
    {
      invalidate: [coursePath],
      success: 'Sub-chapter added.',
    },
  );

  return (
    <div className="flex flex-col gap-3 py-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="figures text-xs text-ink-subtle">
          Ch. {String(chapter.position).padStart(2, '0')}
        </span>
        {renaming ? (
          <form
            className="flex flex-1 gap-2"
            onSubmit={async (e: FormEvent<HTMLFormElement>) => {
              e.preventDefault();
              const title = String(new FormData(e.currentTarget).get('title') ?? '');
              await save.mutateAsync({ title, status: chapter.status });
              setRenaming(false);
            }}
          >
            <Input
              name="title"
              defaultValue={chapter.title}
              aria-label="Chapter title"
              className="h-8 max-w-md"
              autoFocus
            />
            <Button type="submit" size="sm" loading={save.isPending}>
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setRenaming(false)}>
              Cancel
            </Button>
          </form>
        ) : (
          <span className="font-medium text-ink">{chapter.title}</span>
        )}
        <StatusBadge status={chapter.status} />
        {canWrite && !renaming ? (
          <span className="ml-auto flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setRenaming(true)}>
              Rename
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={save.isPending}
              onClick={() =>
                save.mutate({
                  title: chapter.title,
                  status: chapter.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED',
                })
              }
            >
              {chapter.status === 'PUBLISHED' ? 'Unpublish' : 'Publish'}
            </Button>
            <ConfirmButton
              label="Delete"
              title={`Delete “${chapter.title}”?`}
              description="Only empty chapters can be deleted. Move or delete its sub-chapters first."
              confirmLabel="Delete chapter"
              disabled={chapter.subChapters.length > 0}
              onConfirm={() => remove.mutateAsync(undefined)}
            />
          </span>
        ) : null}
      </div>

      {chapter.subChapters.length ? (
        <ReorderList
          className="ml-2"
          items={chapter.subChapters}
          getId={(s) => s.id}
          getName={(s) => s.title}
          disabled={!canWrite}
          onReorder={(ids) => reorder.mutate(ids)}
          render={(s) => (
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="figures text-xs text-ink-subtle">
                {chapter.position}.{s.position}
              </span>
              <Link
                href={`${coursePath.replace('/admin', '')}/sub-chapters/${s.id}`}
                className="font-medium text-primary hover:underline"
              >
                {s.title}
              </Link>
              <StatusBadge status={s.status} />
              {!s.isRequired ? <Badge>Optional</Badge> : null}
              <span className="flex flex-wrap gap-2 text-xs text-ink-subtle">
                <span>
                  {s.video ? `Video ${Math.round(s.video.durationSec / 60)} min` : 'No video'}
                </span>
                <span>·</span>
                <span>
                  Quiz {s.quiz?.questionCount ?? 0}/6
                  {s.quiz?.status === 'PUBLISHED' ? ' published' : ''}
                </span>
                <span>·</span>
                <span>
                  {s.resourceCount} PDF{s.resourceCount === 1 ? '' : 's'}
                </span>
              </span>
              {s.problems.length && s.status !== 'PUBLISHED' ? (
                <span className="basis-full text-xs text-warning">
                  To publish: {s.problems.join(' ')}
                </span>
              ) : null}
            </div>
          )}
        />
      ) : (
        <p className="ml-2 text-sm text-ink-subtle">No sub-chapters yet.</p>
      )}
      {canWrite ? (
        <div className="ml-2">
          <AddForm
            label="New sub-chapter title"
            button="Add sub-chapter"
            busy={addSub.isPending}
            onAdd={(t) => addSub.mutateAsync(t)}
            compact
          />
        </div>
      ) : null}
    </div>
  );
}

function AddForm({
  label,
  button,
  busy,
  onAdd,
  compact,
}: {
  label: string;
  button: string;
  busy: boolean;
  onAdd: (title: string) => Promise<unknown>;
  compact?: boolean;
}) {
  const [title, setTitle] = useState('');
  return (
    <form
      className="flex max-w-xl items-end gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (title.trim().length < 3) return;
        await onAdd(title.trim());
        setTitle('');
      }}
    >
      <Field label={label} className="flex-1">
        <Input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className={compact ? 'h-8' : undefined}
        />
      </Field>
      <Button
        type="submit"
        variant="secondary"
        size={compact ? 'sm' : 'md'}
        loading={busy}
        disabled={title.trim().length < 3}
      >
        {button}
      </Button>
    </form>
  );
}

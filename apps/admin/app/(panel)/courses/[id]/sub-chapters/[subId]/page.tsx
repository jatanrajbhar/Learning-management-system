'use client';

import { Alert, Button, Checkbox, Field, Input, Select, Textarea } from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useState } from 'react';
import { useCan } from '@/components/admin-context';
import { PageTitle, Panel } from '@/components/admin-shell';
import { ConfirmButton, LoadError, Loading, StatusBadge } from '@/components/common';
import { useAction, useApi } from '@/lib/query';
import { QuizBuilder } from './quiz-builder';
import { ResourcesSection } from './resources-section';
import type { SubChapterDetail } from './types';
import { VideoSection } from './video-section';

export default function SubChapterPage({
  params,
}: {
  params: Promise<{ id: string; subId: string }>;
}) {
  const { id: courseId, subId } = use(params);
  const path = `/admin/sub-chapters/${subId}`;
  const { data: sub, error, isLoading } = useApi<SubChapterDetail>(path);
  const canWrite = useCan('courses.write');
  const canQuiz = useCan('quizzes.write');

  if (isLoading) return <Loading />;
  if (error || !sub) return <LoadError error={error} />;

  return (
    <>
      <PageTitle
        eyebrow={
          <span className="flex flex-wrap gap-1">
            <Link href={`/courses/${courseId}`} className="hover:text-ink">
              {sub.chapter.course.title}
            </Link>
            <span aria-hidden>›</span>
            <span>
              Ch. {sub.chapter.position} {sub.chapter.title}
            </span>
          </span>
        }
        title={sub.title}
      >
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <StatusBadge status={sub.status} />
          {sub.isRequired
            ? 'Required: opens the next sub-chapter'
            : 'Optional: not needed to open the next sub-chapter or for the certificate'}
          {sub.studentsStarted ? ` · ${sub.studentsStarted} students have started it` : ''}
        </span>
      </PageTitle>

      <div className="flex flex-col gap-10">
        <DetailsSection sub={sub} courseId={courseId} path={path} canWrite={canWrite} />
        <VideoSection sub={sub} path={path} canWrite={canWrite} />
        <ResourcesSection sub={sub} path={path} canWrite={canWrite} />
        <QuizBuilder sub={sub} path={path} canWrite={canQuiz} />
      </div>
    </>
  );
}

function DetailsSection({
  sub,
  courseId,
  path,
  canWrite,
}: {
  sub: SubChapterDetail;
  courseId: string;
  path: string;
  canWrite: boolean;
}) {
  const router = useRouter();
  const [title, setTitle] = useState(sub.title);
  const [summary, setSummary] = useState(sub.summary ?? '');
  const [isRequired, setIsRequired] = useState(sub.isRequired);
  const course = useApi<{ chapters: { id: string; title: string; position: number }[] }>(
    `/admin/courses/${courseId}`,
  );

  const save = useAction(
    (status: 'DRAFT' | 'PUBLISHED') =>
      api(path, { method: 'PATCH', body: { title, summary, isRequired, status } }),
    { invalidate: [path, `/admin/courses/${courseId}`], success: 'Saved.' },
  );
  const move = useAction((chapterId: string) => api(`${path}/move`, { body: { chapterId } }), {
    invalidate: [path, `/admin/courses/${courseId}`],
    success: 'Moved to the chosen chapter.',
  });
  const remove = useAction(() => api(path, { method: 'DELETE' }), {
    invalidate: [`/admin/courses/${courseId}`],
  });

  return (
    <Panel
      title="Details and publishing"
      actions={
        canWrite ? (
          <>
            {sub.status === 'PUBLISHED' ? (
              <ConfirmButton
                label="Unpublish"
                title="Unpublish this sub-chapter?"
                description="Students will no longer see it. If it was the last published sub-chapter in its chapter, the chapter is unpublished too."
                confirmLabel="Unpublish"
                onConfirm={() => save.mutateAsync('DRAFT')}
              />
            ) : (
              <Button
                size="sm"
                disabled={sub.problems.length > 0}
                loading={save.isPending}
                onClick={() => save.mutate('PUBLISHED')}
              >
                Publish
              </Button>
            )}
            <ConfirmButton
              label="Delete"
              title={`Delete “${sub.title}”?`}
              description="This removes its video link, PDFs and quiz. It is not possible once students have started it."
              confirmLabel="Delete sub-chapter"
              disabled={sub.studentsStarted > 0}
              onConfirm={async () => {
                await remove.mutateAsync(undefined);
                router.push(`/courses/${courseId}`);
              }}
            />
          </>
        ) : null
      }
    >
      {sub.problems.length && sub.status !== 'PUBLISHED' ? (
        <Alert tone="warning" title="Before publishing">
          <ul className="list-disc pl-5">
            {sub.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      <form
        className="grid max-w-3xl gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(sub.status);
        }}
      >
        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} disabled={!canWrite} />
        </Field>
        <Field label="Summary" hint="One or two sentences shown in the course outline.">
          <Textarea
            rows={2}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            disabled={!canWrite}
          />
        </Field>
        <Checkbox
          label="Required"
          description="Required sub-chapters must be completed, with their test passed, before the next one opens, and count towards the certificate."
          checked={isRequired}
          onCheckedChange={(v) => setIsRequired(v === true)}
          disabled={!canWrite}
        />
        {canWrite ? (
          <div className="flex flex-wrap items-end gap-3">
            <Button type="submit" variant="secondary" loading={save.isPending}>
              Save details
            </Button>
            {course.data && course.data.chapters.length > 1 ? (
              <Field label="Move to chapter" className="min-w-64">
                <Select
                  options={course.data.chapters
                    .filter((c) => c.id !== sub.chapter.id)
                    .map((c) => ({ value: c.id, label: `Ch. ${c.position} ${c.title}` }))}
                  placeholder="Choose a chapter"
                  onValueChange={(chapterId) => move.mutate(chapterId)}
                />
              </Field>
            ) : null}
          </div>
        ) : null}
      </form>
    </Panel>
  );
}

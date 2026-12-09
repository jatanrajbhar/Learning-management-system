import { Alert, Button } from '@codeforge/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { serverApi } from '@/lib/server-api';
import { LessonView, type SubChapterView } from './lesson-view';

type Params = Promise<{ slug: string; subId: string }>;

export const metadata: Metadata = { title: 'Lecture' };

export default async function SubChapterPage({ params }: { params: Params }) {
  const { slug, subId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(subId)) notFound();
  const res = await serverApi(`/learn/sub-chapters/${subId}`);
  if (res.status === 404) notFound();
  if (res.status === 403) {
    const body = (await res.json()) as { code: string; message: string };
    // Not subscribed: the course page explains and offers the subscription.
    if (body.code !== 'locked') redirect(`/courses/${slug}`);
    return (
      <div className="flex max-w-xl flex-col gap-6">
        <p className="eyebrow">Locked</p>
        <h1 className="text-3xl">This sub-chapter is not open yet</h1>
        <Alert tone="info">{body.message}</Alert>
        <Button asChild variant="secondary" className="self-start">
          <Link href={`/courses/${slug}`}>Back to the course</Link>
        </Button>
      </div>
    );
  }
  if (!res.ok) throw new Error(`Sub-chapter ${subId} returned ${res.status}`);
  const view = (await res.json()) as SubChapterView;
  if (view.course.slug !== slug) redirect(`/courses/${view.course.slug}/${subId}`);
  return <LessonView view={view} />;
}

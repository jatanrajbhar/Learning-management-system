import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { serverApi } from '@/lib/server-api';
import { PdfViewer } from './pdf-viewer';

type Params = Promise<{ slug: string; subId: string; resourceId: string }>;

export const metadata: Metadata = { title: 'Study PDF' };

export default async function PdfPage({ params }: { params: Params }) {
  const { slug, subId, resourceId } = await params;
  if (![subId, resourceId].every((id) => /^[0-9a-f-]{36}$/i.test(id))) notFound();
  // The sub-chapter view checks subscription and unlocking, and lists its PDFs.
  const res = await serverApi(`/learn/sub-chapters/${subId}`);
  if (res.status === 403) redirect(`/courses/${slug}/${subId}`);
  if (!res.ok) notFound();
  const view = (await res.json()) as { resources: { id: string; title: string }[] };
  const resource = view.resources.find((r) => r.id === resourceId);
  if (!resource) notFound();
  return (
    <PdfViewer
      resourceId={resourceId}
      title={resource.title}
      backHref={`/courses/${slug}/${subId}`}
    />
  );
}

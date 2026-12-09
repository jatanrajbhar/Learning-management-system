import { Alert, Button } from '@codeforge/ui';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { serverApi } from '@/lib/server-api';
import { LiveRoom, type LiveClassView } from './live-room';

export const metadata: Metadata = { title: 'Live class' };

export default async function LiveClassPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const res = await serverApi(`/learn/live/${id}`);
  if (res.status === 404) notFound();
  if (res.status === 403) {
    return (
      <div className="flex max-w-xl flex-col gap-6">
        <p className="eyebrow">Live class</p>
        <h1 className="text-3xl">For subscribers of the course</h1>
        <Alert tone="info">
          Live classes are open to students with an active subscription to the course.
        </Alert>
        <Button asChild variant="secondary" className="self-start">
          <Link href="/courses">See courses</Link>
        </Button>
      </div>
    );
  }
  if (!res.ok) throw new Error(`Live class ${id} returned ${res.status}`);
  return <LiveRoom initial={(await res.json()) as LiveClassView} />;
}

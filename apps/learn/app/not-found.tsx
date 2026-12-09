import { Button } from '@codeforge/ui';
import Link from 'next/link';

export default function NotFound() {
  return (
    <main
      id="main"
      className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-5 px-4 py-16 md:px-8"
    >
      <p className="eyebrow">Error 404</p>
      <h1 className="text-3xl md:text-4xl">This page does not exist</h1>
      <p className="prose-reading text-ink-muted">
        The address may be mistyped, or the lesson may have moved. Your courses and progress are on
        your dashboard.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button asChild>
          <Link href="/dashboard">Dashboard</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/courses">Your courses</Link>
        </Button>
      </div>
    </main>
  );
}

import { Button } from '@codeforge/ui';
import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-page flex-col gap-5 px-4 py-20 md:px-8">
      <p className="eyebrow">Error 404</p>
      <h1 className="text-3xl md:text-4xl">This page does not exist</h1>
      <p className="prose-reading text-ink-muted">
        The address may be mistyped, or the page may have moved. The course, pricing and policies
        are linked below.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button asChild>
          <Link href="/">Home</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/courses">Courses</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/legal">Policies</Link>
        </Button>
      </div>
    </div>
  );
}

import { Button } from '@codeforge/ui';
import Link from 'next/link';

export default function NotFound() {
  return (
    <main
      id="main"
      className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-4 px-4 py-16 md:px-8"
    >
      <p className="eyebrow">Error 404</p>
      <h1 className="text-2xl md:text-3xl">This page does not exist</h1>
      <p className="text-ink-muted">
        The record may have been deleted, or the address may be mistyped.
      </p>
      <div>
        <Button asChild>
          <Link href="/">Back to the dashboard</Link>
        </Button>
      </div>
    </main>
  );
}

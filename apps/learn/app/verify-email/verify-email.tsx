'use client';

import { Alert, Button } from '@codeforge/ui';
import { api, ApiRequestError } from '@codeforge/ui/api';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

type State = { status: 'working' } | { status: 'done' } | { status: 'failed'; message: string };

/** Confirms on load (the link itself is a GET, so mail scanners that only fetch it change nothing). */
export function VerifyEmail({ token }: { token: string }) {
  const [state, setState] = useState<State>(
    token
      ? { status: 'working' }
      : { status: 'failed', message: 'This confirmation link is incomplete.' },
  );
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    window.history.replaceState(null, '', '/verify-email');
    api('/auth/verify-email', { body: { token } })
      .then(() => setState({ status: 'done' }))
      .catch((error: unknown) =>
        setState({
          status: 'failed',
          message:
            error instanceof ApiRequestError
              ? error.body.message
              : 'Something went wrong. Please try again.',
        }),
      );
  }, [token]);

  if (state.status === 'working')
    return (
      <p className="text-ink-muted" role="status">
        Confirming your email address…
      </p>
    );

  if (state.status === 'done') {
    return (
      <div className="flex flex-col gap-5">
        <Alert tone="success" title="Email address confirmed">
          You can now subscribe to a course.
        </Alert>
        <Button asChild size="lg" className="self-start">
          <Link href="/dashboard">Go to your dashboard</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <Alert tone="error" title="We could not confirm your email">
        {state.message}
      </Alert>
      <p className="text-sm text-ink-muted">
        Sign in and use “Send the link again” on your dashboard to get a new link.
      </p>
      <Button asChild variant="secondary" className="self-start">
        <Link href="/login?next=/dashboard">Sign in</Link>
      </Button>
    </div>
  );
}

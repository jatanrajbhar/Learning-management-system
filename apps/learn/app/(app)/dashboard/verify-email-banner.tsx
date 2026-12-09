'use client';

import { Alert, Button } from '@codeforge/ui';
import { api, ApiRequestError } from '@codeforge/ui/api';
import { useState } from 'react';

export function VerifyEmailBanner({ email }: { email: string }) {
  const [state, setState] = useState<{
    busy: boolean;
    message: string | null;
    tone: 'warning' | 'success' | 'error';
  }>({
    busy: false,
    message: null,
    tone: 'warning',
  });

  return (
    <Alert
      tone={state.tone === 'warning' ? 'warning' : state.tone}
      title="Please confirm your email address"
    >
      <div className="flex flex-col gap-3">
        <p>
          We sent a confirmation link to <span className="font-medium text-ink">{email}</span>. You
          need a confirmed address before you can buy a course.
        </p>
        {state.message ? <p className="text-ink">{state.message}</p> : null}
        <Button
          variant="secondary"
          size="sm"
          className="self-start"
          loading={state.busy}
          onClick={async () => {
            setState((s) => ({ ...s, busy: true }));
            try {
              await api('/auth/verify-email/resend', { body: {} });
              setState({ busy: false, tone: 'success', message: 'A new link is on its way.' });
            } catch (error) {
              setState({
                busy: false,
                tone: 'error',
                message:
                  error instanceof ApiRequestError ? error.body.message : 'Please try again.',
              });
            }
          }}
        >
          Send the link again
        </Button>
      </div>
    </Alert>
  );
}

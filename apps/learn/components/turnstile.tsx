'use client';

import { Turnstile as SharedTurnstile } from '@codeforge/ui';

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';

/** LEARN's Turnstile: the shared widget with this app's site key. */
export function Turnstile(props: { onToken: (token: string) => void; resetKey?: number }) {
  return <SharedTurnstile siteKey={SITE_KEY} {...props} />;
}

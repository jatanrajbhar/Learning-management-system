'use client';

import { Button } from '@codeforge/ui';
import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';

const COOKIE = 'codeforge_consent';
const OPEN_EVENT = 'codeforge:cookie-settings';
const MAX_AGE = 180 * 86400;

export type ConsentChoice = 'essential' | 'analytics';

export function readConsent(): ConsentChoice | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(/(?:^|;\s*)codeforge_consent=([^;]+)/);
  const value = match?.[1]?.split(':')[1];
  return value === 'analytics' || value === 'essential' ? value : null;
}

function saveConsent(choice: ConsentChoice) {
  const secure = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${COOKIE}=v1:${choice}; Max-Age=${MAX_AGE}; Path=/; SameSite=Lax${secure}`;
  window.dispatchEvent(new CustomEvent('codeforge:consent', { detail: choice }));
}

/** Essential-only by default; analytics load only after the visitor allows them (SPEC §1). */
function subscribeConsent(onChange: () => void) {
  window.addEventListener('codeforge:consent', onChange);
  return () => window.removeEventListener('codeforge:consent', onChange);
}

export function CookieConsent() {
  // Read the choice straight from the cookie; on the server nothing is shown.
  const consent = useSyncExternalStore(subscribeConsent, readConsent, () => 'server' as const);
  const [reopened, setReopened] = useState(false);

  useEffect(() => {
    const open = () => setReopened(true);
    window.addEventListener(OPEN_EVENT, open);
    return () => window.removeEventListener(OPEN_EVENT, open);
  }, []);

  if (consent === 'server' || (consent !== null && !reopened)) return null;

  const choose = (choice: ConsentChoice) => {
    saveConsent(choice);
    setReopened(false);
  };

  return (
    <section
      aria-label="Cookie choice"
      className="fixed inset-x-0 bottom-0 z-40 animate-rise-in border-t border-rule-strong bg-surface"
    >
      <div className="mx-auto flex max-w-page flex-col gap-4 px-4 py-4 md:flex-row md:items-center md:justify-between md:px-8">
        <p className="max-w-reading text-sm text-ink-muted">
          We use essential cookies to run this site. With your permission we also use
          privacy-friendly analytics to count visits; it does not track you across other websites.{' '}
          <Link href="/legal/cookies" className="text-primary underline underline-offset-4">
            Cookie Policy
          </Link>
        </p>
        <div className="flex shrink-0 gap-3">
          <Button variant="secondary" size="sm" onClick={() => choose('essential')}>
            Essential only
          </Button>
          <Button size="sm" onClick={() => choose('analytics')}>
            Allow analytics
          </Button>
        </div>
      </div>
    </section>
  );
}

/** Footer link that reopens the cookie choice. */
export function CookieSettingsButton() {
  return (
    <button
      type="button"
      className="self-start text-left text-ink-inverse/70 hover:text-ink-inverse"
      onClick={() => window.dispatchEvent(new CustomEvent(OPEN_EVENT))}
    >
      Cookie settings
    </button>
  );
}

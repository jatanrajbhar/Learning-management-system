'use client';

import { Button } from '@codeforge/ui';
import { useState } from 'react';

export function CopyLink({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
      <code className="figures block min-w-0 truncate rounded-sm border border-rule bg-surface px-3 py-2 text-sm">
        {link}
      </code>
      <Button variant="secondary" size="sm" onClick={copy} className="self-start sm:self-auto">
        {copied ? 'Copied' : 'Copy link'}
      </Button>
      <span className="sr-only" aria-live="polite">
        {copied ? 'Link copied to the clipboard.' : ''}
      </span>
    </div>
  );
}

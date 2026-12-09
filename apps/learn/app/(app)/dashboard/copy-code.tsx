'use client';

import { Check, Copy } from 'lucide-react';
import { useState } from 'react';

/** The referral code, with a one-click copy. */
export function CopyCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(code);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          setCopied(false);
        }
      }}
      className="flex items-center justify-between gap-3 rounded-sm border border-rule-input bg-surface px-3 py-2 text-left hover:border-primary"
    >
      <span className="figures text-lg tracking-wider text-ink">{code}</span>
      <span className="flex items-center gap-1.5 text-xs text-ink-subtle" aria-live="polite">
        {copied ? (
          <>
            <Check size={14} strokeWidth={1.5} aria-hidden className="text-success" /> Copied
          </>
        ) : (
          <>
            <Copy size={14} strokeWidth={1.5} aria-hidden /> Copy
            <span className="sr-only"> referral code</span>
          </>
        )}
      </span>
    </button>
  );
}

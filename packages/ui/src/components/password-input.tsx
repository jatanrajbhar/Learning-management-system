'use client';

import { useState } from 'react';
import { cn } from '../lib/cn';
import { Input, type InputProps } from './field';

/** Password input with a text "Show / Hide" toggle (no icon-only button). */
export function PasswordInput({ className, ...props }: Omit<InputProps, 'type' | 'mono'>) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input type={visible ? 'text' : 'password'} className={cn('pr-16', className)} {...props} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-pressed={visible}
        aria-label={visible ? 'Hide password' : 'Show password'}
        className="absolute inset-y-1 right-1 rounded-xs px-2.5 text-sm font-medium text-ink-muted hover:bg-sunken hover:text-ink"
      >
        {visible ? 'Hide' : 'Show'}
      </button>
    </div>
  );
}

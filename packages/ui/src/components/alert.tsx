import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

const tones = {
  info: 'border-primary bg-primary-tint text-ink',
  success: 'border-success bg-success-tint text-ink',
  warning: 'border-accent bg-accent-tint text-ink',
  error: 'border-error bg-error-tint text-ink',
} as const;

export interface AlertProps {
  tone?: keyof typeof tones;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
}

/** Form-level and page-level messages. Errors are announced immediately (role="alert"). */
export function Alert({ tone = 'info', title, children, className }: AlertProps) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn('flex flex-col gap-1 border-l-2 px-4 py-3 text-sm', tones[tone], className)}
    >
      {title ? <p className="font-medium">{title}</p> : null}
      {children ? <div className="text-ink-muted">{children}</div> : null}
    </div>
  );
}

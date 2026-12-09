import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';

const tones = {
  neutral: 'border-rule-strong bg-surface text-ink-muted',
  primary: 'border-transparent bg-primary-tint text-primary',
  accent: 'border-transparent bg-accent-tint text-accent-ink',
  success: 'border-transparent bg-success-tint text-success',
  warning: 'border-transparent bg-warning-tint text-warning',
  error: 'border-transparent bg-error-tint text-error',
} as const;

export type BadgeTone = keyof typeof tones;

export interface BadgeProps extends ComponentProps<'span'> {
  tone?: BadgeTone;
  /** Mono figures for codes and counts (e.g. "HS 8471", "3/3"). */
  mono?: boolean;
}

export function Badge({ tone = 'neutral', mono = false, className, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-xs border px-1.5 py-px text-xs font-medium',
        mono && 'figures',
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}

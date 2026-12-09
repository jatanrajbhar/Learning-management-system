import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface ProgressBarProps {
  /** 0–100. */
  value: number;
  /** Accessible name, e.g. "Course progress". */
  label: string;
  size?: 'sm' | 'md';
  tone?: 'primary' | 'success';
  className?: string;
}

/** A thin bar: navy fill on a sunken track, square ends kept soft (radius-full on a 4–6px bar). */
export function ProgressBar({
  value,
  label,
  size = 'md',
  tone = 'primary',
  className,
}: ProgressBarProps) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={v}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn(
        'w-full overflow-hidden rounded-full bg-sunken',
        size === 'sm' ? 'h-1' : 'h-1.5',
        className,
      )}
    >
      <div
        className={cn(
          'h-full rounded-full transition-[width] duration-200',
          tone === 'success' ? 'bg-success' : 'bg-primary',
        )}
        style={{ width: `${v}%` }}
      />
    </div>
  );
}

export interface StatProps {
  label: ReactNode;
  value: ReactNode;
  /** A short line under the value: context, not a sentence. */
  note?: ReactNode;
  className?: string;
}

/** One figure with its label, for stat strips. Figures are set in mono with tabular numbers. */
export function Stat({ label, value, note, className }: StatProps) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      <dt className="text-xs text-ink-subtle">{label}</dt>
      <dd className="figures text-2xl leading-none text-ink">{value}</dd>
      {note ? <dd className="truncate text-xs text-ink-subtle">{note}</dd> : null}
    </div>
  );
}

/** Initials in a small square: the user's mark in navigation, never a stock avatar. */
export function Avatar({ name, className }: { name: string; className?: string }) {
  const parts = name.trim().split(/\s+/);
  const initials = ((parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : ''))
    .toUpperCase()
    .slice(0, 2);
  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex size-8 shrink-0 items-center justify-center rounded-sm bg-primary text-xs font-semibold tracking-wide text-on-primary',
        className,
      )}
    >
      {initials || '·'}
    </span>
  );
}

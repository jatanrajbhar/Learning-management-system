import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';

export interface TableProps extends ComponentProps<'table'> {
  /** "compact" for dense admin lists. */
  density?: 'comfortable' | 'compact';
  /** Accessible name for the scroll container on narrow screens. */
  label?: string;
}

/**
 * Real tables for real data: hairline rules, tabular figures, no zebra stripes or cards.
 * Wraps in a horizontally scrollable region so wide tables never break the page at 360px.
 */
export function Table({ density = 'comfortable', label, className, ...props }: TableProps) {
  return (
    <div
      className="relative w-full overflow-x-auto"
      role={label ? 'region' : undefined}
      aria-label={label}
      tabIndex={label ? 0 : undefined}
    >
      <table
        data-density={density}
        className={cn(
          'group/table w-full border-collapse text-left text-sm tabular-nums',
          className,
        )}
        {...props}
      />
    </div>
  );
}

export function TableHeader({ className, ...props }: ComponentProps<'thead'>) {
  return <thead className={cn('', className)} {...props} />;
}

export function TableBody({ className, ...props }: ComponentProps<'tbody'>) {
  return <tbody className={cn('', className)} {...props} />;
}

export function TableFooter({ className, ...props }: ComponentProps<'tfoot'>) {
  return <tfoot className={cn('border-t border-ink font-medium', className)} {...props} />;
}

export function TableRow({ className, ...props }: ComponentProps<'tr'>) {
  return (
    <tr
      className={cn('border-b border-rule last:border-b-0 aria-selected:bg-sunken', className)}
      {...props}
    />
  );
}

interface CellAlignment {
  /** Right-align and set in mono tabular figures (amounts, counts, percentages). */
  numeric?: boolean;
}

export function TableHead({
  numeric,
  className,
  scope = 'col',
  ...props
}: ComponentProps<'th'> & CellAlignment) {
  return (
    <th
      scope={scope}
      className={cn(
        scope === 'row'
          ? // Row label in a two-column facts table: aligned with its value, no header rule.
            'px-3 py-3 align-top text-sm font-normal text-ink-muted'
          : 'border-b border-rule-strong px-3 py-2.5 align-bottom text-xs font-medium uppercase tracking-wide text-ink-subtle',
        'first:pl-0 last:pr-0 group-data-[density=compact]/table:py-2',
        numeric && 'text-right',
        className,
      )}
      {...props}
    />
  );
}

export function TableCell({ numeric, className, ...props }: ComponentProps<'td'> & CellAlignment) {
  return (
    <td
      className={cn(
        'px-3 py-3 align-top text-ink first:pl-0 last:pr-0 group-data-[density=compact]/table:py-2',
        numeric && 'figures text-right',
        className,
      )}
      {...props}
    />
  );
}

export function TableCaption({ className, ...props }: ComponentProps<'caption'>) {
  return (
    <caption
      className={cn('caption-bottom pt-3 text-left text-xs text-ink-subtle', className)}
      {...props}
    />
  );
}

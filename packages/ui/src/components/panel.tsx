import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface PanelProps extends Omit<ComponentProps<'section'>, 'title'> {
  /** Small heading in the panel's top bar. */
  title?: ReactNode;
  /** Right side of the top bar: a link or a small button. */
  action?: ReactNode;
  /** No inner padding (lists and tables that run edge to edge). */
  flush?: boolean;
  /** A quieter panel for secondary information. */
  tone?: 'surface' | 'sunken';
}

/**
 * A bordered surface for one block of related content. A 1px rule, no shadow and a 6px radius: a
 * panel separates content, it does not float above the page.
 */
export function Panel({
  title,
  action,
  flush = false,
  tone = 'surface',
  className,
  children,
  ...props
}: PanelProps) {
  return (
    <section
      className={cn(
        'min-w-0 rounded-md border border-rule',
        tone === 'surface' ? 'bg-surface' : 'bg-sunken/60',
        className,
      )}
      {...props}
    >
      {title || action ? (
        <header className="flex min-h-12 items-center justify-between gap-3 border-b border-rule px-4 py-2.5 md:px-5">
          {title ? <h2 className="font-sans text-sm font-semibold text-ink">{title}</h2> : <span />}
          {action ? <div className="flex shrink-0 items-center gap-2 text-sm">{action}</div> : null}
        </header>
      ) : null}
      <div className={flush ? undefined : 'p-4 md:p-5'}>{children}</div>
    </section>
  );
}

/** Rows inside a flush panel, separated by hairlines. */
export function PanelList({ className, ...props }: ComponentProps<'ul'>) {
  return <ul className={cn('flex flex-col divide-y divide-rule', className)} {...props} />;
}

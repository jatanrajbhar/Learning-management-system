import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface PageHeaderProps {
  title: ReactNode;
  /** Small text above the title: a section name, or breadcrumbs. */
  eyebrow?: ReactNode;
  description?: ReactNode;
  /** Buttons on the right (below the title on phones). */
  actions?: ReactNode;
  /** Extra content under the description, e.g. a progress bar or meta line. */
  children?: ReactNode;
  className?: string;
}

/** The top of an application page: what this is, one line about it, and what you can do here. */
export function PageHeader({
  title,
  eyebrow,
  description,
  actions,
  children,
  className,
}: PageHeaderProps) {
  return (
    <header
      className={cn('flex flex-col gap-4 md:flex-row md:items-end md:justify-between', className)}
    >
      <div className="flex min-w-0 max-w-reading flex-col gap-2">
        {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
        <h1 className="text-2xl md:text-3xl">{title}</h1>
        {description ? <p className="text-ink-muted">{description}</p> : null}
        {children}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

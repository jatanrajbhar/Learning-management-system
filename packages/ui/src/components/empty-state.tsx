import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface EmptyStateProps {
  title: ReactNode;
  description?: ReactNode;
  /** Small label above the title, e.g. "Enquiries". */
  eyebrow?: ReactNode;
  /** A Button or link. */
  action?: ReactNode;
  className?: string;
}

/**
 * Plain, left-aligned empty state: a hairline, a short statement of what is missing and
 * what to do next. No illustrations.
 */
export function EmptyState({ title, description, eyebrow, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex max-w-reading flex-col items-start gap-2 border-t border-rule py-10',
        className,
      )}
    >
      {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
      <h3 className="font-serif text-xl">{title}</h3>
      {description ? <p className="text-ink-muted">{description}</p> : null}
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}

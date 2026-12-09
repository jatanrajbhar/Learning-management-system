import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface SectionLabelProps {
  /** 1 → "01" */
  number: number;
  children: ReactNode;
  className?: string;
}

/** Numbered section marker in the house style: "01 — Classification". */
export function SectionLabel({ number, children, className }: SectionLabelProps) {
  return (
    <p className={cn('eyebrow flex items-baseline gap-2', className)}>
      <span className="text-accent-ink">{String(number).padStart(2, '0')}</span>
      <span aria-hidden>—</span>
      <span>{children}</span>
    </p>
  );
}

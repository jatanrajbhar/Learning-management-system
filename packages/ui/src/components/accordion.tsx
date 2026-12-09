'use client';

import * as AccordionPrimitive from '@radix-ui/react-accordion';
import { Plus } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';

export const Accordion = AccordionPrimitive.Root;

export function AccordionItem({
  className,
  ...props
}: ComponentProps<typeof AccordionPrimitive.Item>) {
  return (
    <AccordionPrimitive.Item
      className={cn('border-b border-rule first:border-t', className)}
      {...props}
    />
  );
}

export function AccordionTrigger({
  className,
  children,
  ...props
}: ComponentProps<typeof AccordionPrimitive.Trigger>) {
  return (
    <AccordionPrimitive.Header className="flex">
      <AccordionPrimitive.Trigger
        className={cn(
          'group flex flex-1 items-start justify-between gap-6 py-4 text-left font-serif text-lg font-semibold text-ink',
          'hover:text-primary',
          className,
        )}
        {...props}
      >
        <span>{children}</span>
        <Plus
          aria-hidden
          strokeWidth={1.5}
          className="mt-1 size-4 shrink-0 text-ink-muted transition-transform duration-150 group-data-[state=open]:rotate-45"
        />
      </AccordionPrimitive.Trigger>
    </AccordionPrimitive.Header>
  );
}

export function AccordionContent({
  className,
  children,
  ...props
}: ComponentProps<typeof AccordionPrimitive.Content>) {
  return (
    <AccordionPrimitive.Content className="data-[state=open]:animate-fade-in" {...props}>
      <div className={cn('prose-reading pb-5 pr-10 text-ink-muted', className)}>{children}</div>
    </AccordionPrimitive.Content>
  );
}

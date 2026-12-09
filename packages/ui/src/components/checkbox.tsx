'use client';

import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import { Check, Minus } from 'lucide-react';
import { useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../lib/cn';

export interface CheckboxProps extends Omit<
  ComponentProps<typeof CheckboxPrimitive.Root>,
  'children'
> {
  /** Visible label. Required for accessibility unless aria-label is supplied. */
  label?: ReactNode;
  description?: ReactNode;
  error?: ReactNode;
}

export function Checkbox({ label, description, error, id, className, ...props }: CheckboxProps) {
  const generated = useId();
  const controlId = id ?? `checkbox-${generated}`;
  const descriptionId = description ? `${controlId}-description` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;

  const box = (
    <CheckboxPrimitive.Root
      id={controlId}
      aria-describedby={[descriptionId, errorId].filter(Boolean).join(' ') || undefined}
      aria-invalid={error ? true : undefined}
      className={cn(
        'peer mt-0.5 inline-flex size-[1.125rem] shrink-0 items-center justify-center rounded-xs border border-rule-input bg-surface text-on-primary',
        'data-[state=checked]:border-primary data-[state=checked]:bg-primary',
        'data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary',
        'disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-error',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="group inline-flex">
        <Check
          aria-hidden
          className="size-3.5 group-data-[state=indeterminate]:hidden"
          strokeWidth={2}
        />
        <Minus
          aria-hidden
          className="hidden size-3.5 group-data-[state=indeterminate]:block"
          strokeWidth={2}
        />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );

  if (!label) return box;

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-start gap-2.5">
        {box}
        <div className="flex flex-col gap-0.5">
          <label
            htmlFor={controlId}
            className="cursor-pointer text-sm leading-snug text-ink peer-disabled:cursor-not-allowed"
          >
            {label}
          </label>
          {description ? (
            <p id={descriptionId} className="text-sm text-ink-subtle">
              {description}
            </p>
          ) : null}
        </div>
      </div>
      {error ? (
        <p id={errorId} className="pl-7 text-sm text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

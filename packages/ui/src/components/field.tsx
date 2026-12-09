'use client';

import { createContext, useContext, useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../lib/cn';

interface FieldContextValue {
  id: string;
  describedBy: string | undefined;
  invalid: boolean;
  required: boolean;
}

const FieldContext = createContext<FieldContextValue | null>(null);

/** Read by Input, Textarea and Select so they are labelled and described automatically. */
export function useFieldControl(): FieldContextValue | null {
  return useContext(FieldContext);
}

export interface FieldProps {
  label: ReactNode;
  /** Help text shown under the label. */
  hint?: ReactNode;
  /** Error message; marks the control aria-invalid and links it via aria-describedby. */
  error?: ReactNode;
  required?: boolean;
  /** Optional explicit id for the control. */
  id?: string;
  className?: string;
  children: ReactNode;
}

export function Field({
  label,
  hint,
  error,
  required = false,
  id,
  className,
  children,
}: FieldProps) {
  const generated = useId();
  const controlId = id ?? `field-${generated}`;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <FieldContext.Provider
      value={{ id: controlId, describedBy, invalid: Boolean(error), required }}
    >
      <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
        <Label htmlFor={controlId}>
          {label}
          {required ? (
            <span className="ml-1 text-ink-subtle" aria-hidden>
              *
            </span>
          ) : null}
        </Label>
        {hint ? (
          <p id={hintId} className="text-sm text-ink-subtle">
            {hint}
          </p>
        ) : null}
        {children}
        {error ? (
          <p id={errorId} className="text-sm break-words text-error">
            {error}
          </p>
        ) : null}
      </div>
    </FieldContext.Provider>
  );
}

export function Label({ className, ...props }: ComponentProps<'label'>) {
  return <label className={cn('text-sm font-medium text-ink', className)} {...props} />;
}

const controlBase =
  'w-full rounded-sm border border-rule-input bg-surface px-3 text-base text-ink placeholder:text-ink-subtle ' +
  'focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus ' +
  'disabled:cursor-not-allowed disabled:bg-sunken disabled:text-ink-subtle ' +
  'aria-invalid:border-error aria-invalid:focus-visible:outline-error';

export interface InputProps extends ComponentProps<'input'> {
  /** Use monospaced tabular figures (GSTIN, HS codes, amounts). */
  mono?: boolean;
}

export function Input({ className, mono = false, id, ...props }: InputProps) {
  const field = useFieldControl();
  return (
    <input
      id={id ?? field?.id}
      aria-describedby={field?.describedBy}
      aria-invalid={field?.invalid || undefined}
      required={field?.required || props.required}
      className={cn(controlBase, 'h-10', mono && 'figures tracking-normal', className)}
      {...props}
    />
  );
}

export function Textarea({ className, id, rows = 5, ...props }: ComponentProps<'textarea'>) {
  const field = useFieldControl();
  return (
    <textarea
      id={id ?? field?.id}
      rows={rows}
      aria-describedby={field?.describedBy}
      aria-invalid={field?.invalid || undefined}
      required={field?.required || props.required}
      className={cn(controlBase, 'min-h-24 py-2 leading-relaxed', className)}
      {...props}
    />
  );
}

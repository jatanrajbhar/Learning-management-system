'use client';

import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTrigger,
  type BadgeTone,
  type ButtonProps,
} from '@codeforge/ui';
import { ApiRequestError } from '@codeforge/ui/api';
import { useState, type ReactNode } from 'react';

const STATUS_TONES: Record<string, BadgeTone> = {
  PUBLISHED: 'success',
  ACTIVE: 'success',
  active: 'success',
  READY: 'success',
  DRAFT: 'neutral',
  NEW: 'primary',
  OPEN: 'warning',
  ANSWERED: 'success',
  RESOLVED: 'neutral',
  REVIEWED: 'success',
  REPLIED: 'success',
  CLOSED: 'neutral',
  ARCHIVED: 'warning',
  DISABLED: 'error',
  inactive: 'neutral',
  scheduled: 'primary',
  expired: 'warning',
  used_up: 'warning',
  PROCESSING: 'warning',
  PENDING: 'warning',
  FAILED: 'error',
  CREATED: 'neutral',
  PAID: 'success',
  CAPTURED: 'success',
  PROCESSED: 'success',
  CANCELLED: 'neutral',
  SCHEDULED: 'primary',
  LIVE: 'error',
  ENDED: 'neutral',
  RECORDING: 'error',
  ATTACHED: 'success',
  REFUNDED: 'neutral',
  PARTIALLY_REFUNDED: 'warning',
  REGISTERED: 'neutral',
  SUBSCRIBED: 'success',
  VOID: 'neutral',
  ISSUED: 'success',
  BLOCKED: 'error',
  IN_PROGRESS: 'primary',
  COMPLETED: 'success',
  REJECTED: 'neutral',
};

const LABELS: Record<string, string> = {
  used_up: 'Used up',
  PUBLISHED: 'Published',
  DRAFT: 'Draft',
  ARCHIVED: 'Archived',
  NEW: 'New',
  OPEN: 'Waiting for a reply',
  ANSWERED: 'Answered',
  RESOLVED: 'Resolved',
  REVIEWED: 'Reviewed',
  REPLIED: 'Replied',
  CLOSED: 'Closed',
  ACTIVE: 'Active',
  DISABLED: 'Disabled',
  READY: 'Ready',
  PROCESSING: 'Processing',
  CREATED: 'Awaiting payment',
  PAID: 'Paid',
  CAPTURED: 'Captured',
  PROCESSED: 'Processed',
  PARTIALLY_REFUNDED: 'Partly refunded',
  REFUNDED: 'Refunded',
  CANCELLED: 'Cancelled',
  SCHEDULED: 'Scheduled',
  LIVE: 'Live now',
  ENDED: 'Ended',
  RECORDING: 'Recording',
  ATTACHED: 'Attached',
  FAILED: 'Failed',
  PENDING: 'Pending',
  REGISTERED: 'Registered',
  SUBSCRIBED: 'Subscribed',
  VOID: 'Void',
  ISSUED: 'Given',
  BLOCKED: 'Blocked',
  IN_PROGRESS: 'In progress',
  COMPLETED: 'Completed',
  REJECTED: 'Rejected',
};

export function StatusBadge({ status }: { status: string }) {
  const label =
    LABELS[status] ?? status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, ' ');
  return <Badge tone={STATUS_TONES[status] ?? 'neutral'}>{label}</Badge>;
}

/** A button that asks for confirmation in a dialog before running a destructive action. */
export function ConfirmButton({
  label,
  title,
  description,
  confirmLabel = 'Confirm',
  onConfirm,
  variant = 'secondary',
  confirmVariant = 'danger',
  size = 'sm',
  disabled,
}: {
  label: ReactNode;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  onConfirm: () => Promise<unknown>;
  variant?: ButtonProps['variant'];
  confirmVariant?: ButtonProps['variant'];
  size?: ButtonProps['size'];
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant={variant} size={size} disabled={disabled}>
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent title={title} size="sm">
        <div className="text-sm text-ink-muted">{description}</div>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost">Cancel</Button>
          </DialogClose>
          <Button
            variant={confirmVariant}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
                setOpen(false);
              } catch {
                // The action's own error toast explains what happened.
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Field errors from the API for react-hook-form, plus the form-level message. */
export function serverFieldErrors(error: unknown): {
  message: string;
  fields: Record<string, string>;
} {
  if (error instanceof ApiRequestError)
    return { message: error.body.message, fields: error.body.fieldErrors ?? {} };
  return { message: 'Something went wrong. Please try again.', fields: {} };
}

export function FormError({ message }: { message: string | null }) {
  return message ? <Alert tone="error">{message}</Alert> : null;
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <p className="py-6 text-sm text-ink-subtle" role="status">
      {label}
    </p>
  );
}

export function LoadError({ error }: { error: unknown }) {
  return (
    <Alert tone="error" title="Could not load this page">
      {error instanceof ApiRequestError ? error.body.message : 'Please reload the page.'}
    </Alert>
  );
}

/** Text shown once, to be copied: one-time passwords. */
export function SecretValue({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <code className="figures select-all rounded-xs bg-sunken px-3 py-2 text-base">{value}</code>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => {
          void navigator.clipboard?.writeText(value);
          setCopied(true);
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  );
}

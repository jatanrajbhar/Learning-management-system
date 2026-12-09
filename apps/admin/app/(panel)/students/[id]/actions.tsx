'use client';

import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogTrigger,
  Field,
  Input,
  Select,
  Textarea,
} from '@codeforge/ui';
import { api } from '@codeforge/ui/api';
import { useState, type FormEvent, type ReactNode } from 'react';
import { ConfirmButton, FormError, serverFieldErrors } from '@/components/common';
import { fmtDay } from '@/lib/can';
import { useAction } from '@/lib/query';
import type { Profile } from './sections';

type Failure = { message: string; fields: Record<string, string> } | null;
const DAY = 86_400_000;
/** "2027-03-31" in Indian time, for date inputs. */
const istDate = (d: Date) => new Date(d.getTime() + 19_800_000).toISOString().slice(0, 10);

/** A dialog holding one form; errors from the API land on its fields. */
function FormDialog({
  trigger,
  title,
  description,
  submitLabel,
  danger,
  onSubmit,
  children,
}: {
  trigger: ReactNode;
  title: string;
  description?: ReactNode;
  submitLabel: string;
  danger?: boolean;
  onSubmit: () => Promise<unknown>;
  children: (fields: Record<string, string>) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFailure(null);
    try {
      await onSubmit();
      setOpen(false);
    } catch (err) {
      setFailure(serverFieldErrors(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        setFailure(null);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent title={title} description={description} size="sm">
        <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
          <FormError message={failure?.message ?? null} />
          {children(failure?.fields ?? {})}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost">Cancel</Button>
            </DialogClose>
            <Button type="submit" variant={danger ? 'danger' : 'primary'} loading={busy}>
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function StudentActions({ profile }: { profile: Profile }) {
  const s = profile.student;
  const key = `/admin/students/${s.id}`;
  const opts = (success: string) => ({
    invalidate: [key, '/admin/students?'],
    success,
    silentError: true,
  });

  const [courseId, setCourseId] = useState(profile.courses[0]?.id ?? '');
  const defaultUntil = (id: string) =>
    istDate(
      new Date(Date.now() + (profile.courses.find((c) => c.id === id)?.validityDays ?? 365) * DAY),
    );
  const [until, setUntil] = useState(() => defaultUntil(courseId));
  const [note, setNote] = useState('');
  const grant = useAction(
    () =>
      api(`${key}/entitlements`, {
        body: { courseId, validUntil: until, note: note || undefined },
      }),
    opts('Access granted.'),
  );

  const [reason, setReason] = useState('');
  const block = useAction(
    () => api(`${key}/block`, { body: { reason } }),
    opts('Student blocked and signed out.'),
  );
  const unblock = useAction(
    () => api(`${key}/unblock`, { method: 'POST' }),
    opts('Student unblocked.'),
  );
  const signOut = useAction(
    () => api<{ signedOut: number }>(`${key}/sign-out`, { method: 'POST' }),
    {
      invalidate: [key],
      success: (r) => `Signed out of ${r.signedOut} ${r.signedOut === 1 ? 'session' : 'sessions'}.`,
    },
  );

  const [name, setName] = useState(s.fullName);
  const rename = useAction(
    () =>
      api<{ certificatesToReissue: number }>(`${key}/name`, {
        method: 'PATCH',
        body: { fullName: name },
      }),
    {
      invalidate: [key],
      success: (r) =>
        r.certificatesToReissue
          ? `Name corrected. Reissue ${r.certificatesToReissue} certificate${r.certificatesToReissue === 1 ? '' : 's'} from Certificates to print it.`
          : 'Name corrected.',
      silentError: true,
    },
  );
  const exclude = useAction(
    (excluded: boolean) =>
      api(`/admin/students/${s.id}/leaderboard-exclusion`, { body: { excluded } }),
    { invalidate: [key], success: 'Leaderboard updated.' },
  );

  return (
    <div className="flex flex-wrap gap-2">
      <FormDialog
        trigger={<Button size="sm">Grant access</Button>}
        title="Grant access"
        description="Gives access without payment, from today. No invoice is raised."
        submitLabel="Grant access"
        onSubmit={() => grant.mutateAsync(undefined)}
      >
        {(f) => (
          <>
            <Field label="Course" error={f.courseId}>
              <Select
                value={courseId}
                onValueChange={(v) => {
                  setCourseId(v);
                  setUntil(defaultUntil(v));
                }}
                options={profile.courses.map((c) => ({ value: c.id, label: c.title }))}
              />
            </Field>
            <Field
              label="Access until"
              hint="Access ends at midnight Indian time on this day."
              error={f.validUntil}
            >
              <Input type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
            </Field>
            <Field
              label="Note (optional)"
              hint="For example: faculty guest, or a replacement for a failed payment."
              error={f.note}
            >
              <Input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </>
        )}
      </FormDialog>

      <FormDialog
        trigger={
          <Button size="sm" variant="secondary">
            Correct name
          </Button>
        }
        title="Correct the student's name"
        description="This is the name printed on certificates. Certificates already issued keep the old name until they are reissued."
        submitLabel="Save name"
        onSubmit={() => rename.mutateAsync(undefined)}
      >
        {(f) => (
          <Field label="Full name" error={f.fullName}>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
        )}
      </FormDialog>

      <ConfirmButton
        label="Sign out everywhere"
        title={`Sign ${s.fullName} out of every device?`}
        description="Every session ends at once. The student can sign in again with their password."
        confirmLabel="Sign out"
        onConfirm={() => signOut.mutateAsync(undefined)}
      />

      <ConfirmButton
        label={s.leaderboardExcluded ? 'Show on leaderboard' : 'Remove from leaderboard'}
        title={
          s.leaderboardExcluded
            ? 'Show this student on leaderboards again?'
            : 'Remove this student from leaderboards?'
        }
        description={
          s.leaderboardExcluded
            ? 'They are ranked again from their first attempts.'
            : 'They keep their progress and certificates but are not ranked or shown, in any course.'
        }
        confirmVariant="primary"
        confirmLabel={s.leaderboardExcluded ? 'Show' : 'Remove'}
        onConfirm={() => exclude.mutateAsync(!s.leaderboardExcluded)}
      />

      {s.status === 'BLOCKED' ? (
        <ConfirmButton
          label="Unblock"
          title={`Unblock ${s.fullName}?`}
          description="They can sign in again and their access works as before."
          confirmVariant="primary"
          confirmLabel="Unblock"
          onConfirm={() => unblock.mutateAsync(undefined)}
        />
      ) : (
        <FormDialog
          trigger={
            <Button size="sm" variant="secondary">
              Block
            </Button>
          }
          title={`Block ${s.fullName}?`}
          description="They are signed out of every device at once, cannot sign in, and are taken off the leaderboard. Their access, payments and progress are kept."
          submitLabel="Block student"
          danger
          onSubmit={() => block.mutateAsync(undefined)}
        >
          {(f) => (
            <Field
              label="Reason"
              hint="Recorded in the audit log and shown to staff."
              error={f.reason}
            >
              <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
          )}
        </FormDialog>
      )}
    </div>
  );
}

type Entitlement = Profile['entitlements'][number];

export function ExtendDialog({
  studentId,
  entitlement,
}: {
  studentId: string;
  entitlement: Entitlement;
}) {
  const [until, setUntil] = useState(istDate(new Date(entitlement.validUntil)));
  const extend = useAction(
    () =>
      api(`/admin/students/${studentId}/entitlements/${entitlement.id}`, {
        method: 'PATCH',
        body: { validUntil: until },
      }),
    {
      invalidate: [`/admin/students/${studentId}`],
      success: 'Access date changed.',
      silentError: true,
    },
  );
  return (
    <FormDialog
      trigger={
        <Button size="sm" variant="ghost">
          Change end date
        </Button>
      }
      title={`Access to ${entitlement.course.title}`}
      description={`Currently until ${fmtDay(entitlement.validUntil)}. A later date extends access; an earlier one shortens it.`}
      submitLabel="Save date"
      onSubmit={() => extend.mutateAsync(undefined)}
    >
      {(f) => (
        <Field
          label="Access until"
          hint="Access ends at midnight Indian time on this day."
          error={f.validUntil}
        >
          <Input type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
        </Field>
      )}
    </FormDialog>
  );
}

export function RevokeAccessDialog({
  studentId,
  entitlement,
}: {
  studentId: string;
  entitlement: Entitlement;
}) {
  const [reason, setReason] = useState('');
  const revoke = useAction(
    () =>
      api(`/admin/students/${studentId}/entitlements/${entitlement.id}/revoke`, {
        body: { reason },
      }),
    { invalidate: [`/admin/students/${studentId}`], success: 'Access revoked.', silentError: true },
  );
  return (
    <FormDialog
      trigger={
        <Button size="sm" variant="ghost">
          Revoke
        </Button>
      }
      title={`Revoke access to ${entitlement.course.title}?`}
      description="The student loses access at once. To refund a payment, use Payments instead: a refund can end access as well."
      submitLabel="Revoke access"
      danger
      onSubmit={() => revoke.mutateAsync(undefined)}
    >
      {(f) => (
        <Field label="Reason" hint="Recorded in the audit log." error={f.reason}>
          <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      )}
    </FormDialog>
  );
}

'use client';

import { Alert, Badge, Button, Field, Input, PasswordInput, Panel, type BadgeTone } from '@codeforge/ui';
import { api, applyServerErrors } from '@codeforge/ui/api';
import { dataRequestSchema } from '@codeforge/validation';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { shortDate } from '@/lib/billing';

export interface DataRequestRow {
  id: string;
  type: 'EXPORT' | 'DELETE';
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'REJECTED';
  requestedAt: string;
  resolvedAt: string | null;
  reason: string | null;
  downloadUntil: string | null;
  canDownload: boolean;
}

const STATUS: Record<DataRequestRow['status'], { label: string; tone: BadgeTone }> = {
  PENDING: { label: 'Waiting', tone: 'neutral' },
  IN_PROGRESS: { label: 'In progress', tone: 'primary' },
  COMPLETED: { label: 'Done', tone: 'success' },
  REJECTED: { label: 'Closed', tone: 'neutral' },
};

type DeleteValues = { type: 'DELETE'; password: string; confirm: string };

export function DataRequests({ initial }: { initial: DataRequestRow[] }) {
  const router = useRouter();
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const open = (type: DataRequestRow['type']) =>
    initial.find((r) => r.type === type && (r.status === 'PENDING' || r.status === 'IN_PROGRESS'));
  const exports = initial.filter((r) => r.type === 'EXPORT');

  const requestExport = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await api('/me/data-requests', { body: { type: 'EXPORT' } });
      setMessage({
        tone: 'success',
        text: 'Request received. We will email you when your data is ready to download.',
      });
      router.refresh();
    } catch (error) {
      setMessage({ tone: 'error', text: applyServerErrors(error, () => undefined, []) });
    } finally {
      setBusy(false);
    }
  };
  const cancel = async (id: string) => {
    await api(`/me/data-requests/${id}/cancel`, { method: 'POST' }).catch(() => undefined);
    router.refresh();
  };

  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<DeleteValues>({
    resolver: zodResolver(dataRequestSchema) as never,
    defaultValues: { type: 'DELETE', password: '', confirm: '' },
  });
  const [deleteMessage, setDeleteMessage] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);
  const requestDelete = handleSubmit(async (values) => {
    setDeleteMessage(null);
    try {
      await api('/me/data-requests', { body: values });
      reset();
      setDeleteMessage({
        tone: 'success',
        text: 'Request received. Our team will delete your account and email you when it is done. Until then you can still use your account, and you can cancel the request below.',
      });
      router.refresh();
    } catch (error) {
      setDeleteMessage({
        tone: 'error',
        text: applyServerErrors(error, setError as never, ['password', 'confirm']),
      });
    }
  });

  const pendingExport = open('EXPORT');
  const pendingDelete = open('DELETE');

  return (
    <>
      <Panel title="A copy of your data" className="max-w-reading">
        <div className="flex flex-col gap-4">
          <p className="text-sm text-ink-muted">
            One file (JSON, readable in any text editor) with your profile, consents, access,
            orders, progress, test answers, certificates, referrals, live-class attendance and
            sign-in history. It stays available for 7 days.
          </p>
          {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
          {pendingExport ? (
            <p className="text-sm">
              Requested {shortDate(pendingExport.requestedAt)} — we will email you when it is ready.
              {pendingExport.status === 'PENDING' ? (
                <Button variant="link" className="ml-3" onClick={() => cancel(pendingExport.id)}>
                  Cancel request
                </Button>
              ) : null}
            </p>
          ) : (
            <Button
              variant="secondary"
              className="self-start"
              loading={busy}
              onClick={requestExport}
            >
              Request a copy of my data
            </Button>
          )}
          {exports.length ? (
            <ul className="flex flex-col border-t border-rule">
              {exports.map((r) => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-3 border-b border-rule py-3 text-sm"
                >
                  <span>
                    Requested {shortDate(r.requestedAt)}
                    {r.reason ? (
                      <span className="block text-xs text-ink-subtle">{r.reason}</span>
                    ) : null}
                  </span>
                  <span className="flex items-center gap-3">
                    {r.canDownload ? (
                      <a
                        href={`/api/me/data-requests/${r.id}/download`}
                        className="text-primary hover:underline"
                      >
                        Download (until {shortDate(r.downloadUntil!)})
                      </a>
                    ) : r.status === 'COMPLETED' ? (
                      <span className="text-ink-subtle">Expired</span>
                    ) : null}
                    <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </Panel>

      <Panel title="Delete your account" className="max-w-reading border-error/40">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2 text-sm text-ink-muted">
            <p>When your account is deleted:</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>
                your profile, progress, test answers, sign-in history and live-class records are
                erased, and you can no longer sign in;
              </li>
              <li>any remaining course access ends, without a refund;</li>
              <li>invoices and payment records are kept for the period required by GST law;</li>
              <li>
                certificates you have earned remain verifiable on our website, so anyone you have
                shown them to can still check them.
              </li>
            </ul>
            <p>Download a copy of your data first if you want one. Deletion cannot be undone.</p>
          </div>
          {deleteMessage ? <Alert tone={deleteMessage.tone}>{deleteMessage.text}</Alert> : null}
          {pendingDelete ? (
            <p className="text-sm">
              Deletion requested {shortDate(pendingDelete.requestedAt)}.
              {pendingDelete.status === 'PENDING' ? (
                <Button variant="link" className="ml-3" onClick={() => cancel(pendingDelete.id)}>
                  Cancel deletion
                </Button>
              ) : (
                ' Our team is working on it.'
              )}
            </p>
          ) : (
            <form onSubmit={requestDelete} noValidate className="flex max-w-md flex-col gap-4">
              <Field label="Your password" error={errors.password?.message}>
                <PasswordInput autoComplete="current-password" {...register('password')} />
              </Field>
              <Field label="Type DELETE to confirm" error={errors.confirm?.message}>
                <Input autoComplete="off" spellCheck={false} {...register('confirm')} />
              </Field>
              <Button type="submit" variant="danger" loading={isSubmitting} className="self-start">
                Request account deletion
              </Button>
            </form>
          )}
        </div>
      </Panel>
    </>
  );
}
